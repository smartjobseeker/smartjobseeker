/**
 * A posting's formal requirements, read once and kept on the job.
 *
 * The `extract_job_requirements` prompt reads them from the posting
 * (lib/job-requirements.ts says what they are and how a profile is held
 * against them). A posting is shared by every profile it matched, so the
 * reading is too: the first match pays for it, and the rest read
 * `jobs.requirements`.
 *
 * Read on demand, by the matcher, rather than by the parser. Six paths write a
 * job (the scraper, feeds, the corpus, a paste, MCP, a batch), and every one of
 * them that matters ends in a match. The same hash-gating as the shortened
 * description (compact-description.ts): an edited posting is read again, and a
 * failed one is not retried until it changes.
 *
 * What the model returns is checked before it is kept. An entry whose quote is
 * not in the posting is dropped: a requirement caps a score, and one the
 * posting never stated would cost the applicant a job on the model's word.
 */

import { createHash } from 'node:crypto';
import { eq } from 'drizzle-orm';
import { dbDirect as db } from '#lib/server/db/index.ts';
import { jobs } from '#lib/server/db/schema.ts';
import { runProfileAiChat } from '#lib/server/ai-chat/job-utils.ts';
import {
	REQUIREMENT_KINDS,
	languageCode,
	type JobRequirement,
	type RequirementKind
} from '#lib/job-requirements.ts';

/** The columns this needs; spread into a caller's own column selection. */
export const REQUIREMENT_COLUMNS = {
	id: true,
	title: true,
	job_description: true,
	skills_required: true,
	skills_preferred: true,
	requirements: true,
	requirements_hash: true,
	requirements_status: true
} as const;

export interface RequirementsJob {
	id: number;
	title: string | null;
	job_description: string | null;
	skills_required: unknown;
	skills_preferred: unknown;
	requirements: JobRequirement[] | null;
	requirements_hash: string | null;
	requirements_status: string | null;
}

const list = (value: unknown): string[] =>
	Array.isArray(value) ? value.filter((v): v is string => typeof v === 'string') : [];

/**
 * What the prompt reads: the title, the description, and the parser's skill
 * lists, which is where a "Fluent Dutch" or "Bachelor's degree" sometimes
 * lands when the description was cut to fit.
 */
export function requirementsInput(
	job: Omit<RequirementsJob, 'id' | 'requirements' | 'requirements_hash' | 'requirements_status'>
): string {
	const parts: string[] = [];
	if (job.title?.trim()) parts.push(`Title: ${job.title.trim()}`);
	if (job.job_description?.trim()) parts.push(job.job_description.trim());
	const required = list(job.skills_required);
	const preferred = list(job.skills_preferred);
	if (required.length)
		parts.push(`Requirements listed:\n${required.map((s) => `- ${s}`).join('\n')}`);
	if (preferred.length)
		parts.push(`Nice to have, listed:\n${preferred.map((s) => `- ${s}`).join('\n')}`);
	return parts.join('\n\n');
}

const sha256 = (s: string) => createHash('sha256').update(s).digest('hex');

/** Lowercase, one space, no quotes or bullets: what two copies of a phrase share. */
function squash(text: string): string {
	return text
		.toLowerCase()
		.replace(/[‘’“”"'`*•·–—-]/g, ' ')
		.replace(/\s+/g, ' ')
		.trim();
}

/**
 * Whether a quote is in the posting. Exact up to case, spacing and
 * punctuation; failing that, every word of four letters or more is, which
 * lets a quote that joins two bullet lines through.
 */
export function quoteInPosting(quote: string, posting: string): boolean {
	const q = squash(quote);
	if (!q) return false;
	const p = squash(posting);
	if (p.includes(q)) return true;
	const words = q.split(' ').filter((w) => w.length >= 4);
	return words.length >= 2 && words.every((w) => p.includes(w));
}

/**
 * Kinds kept. `other` is asked for, so a minimum age has somewhere to go
 * rather than being filed as a clearance, but not kept: on the matcher golden
 * set both entries it got were noise ("Meertalig", a soft skill).
 */
const KINDS = new Set<string>(REQUIREMENT_KINDS.filter((kind) => kind !== 'other'));

/**
 * Wording that accepts something other than the diploma. The prompt says so,
 * and the model still answered "no equivalent" on every "werk- en denkniveau"
 * line of the matcher golden set (5 of 5, 2026-12-19), which made a hard miss
 * of a posting that asks for a level of thinking. Unambiguous enough to settle
 * in code.
 */
const EQUIVALENT_WORDING =
	/denkniveau|or equivalent|equivalent experience|of gelijkwaardig|or comparable|of vergelijkbaar/i;
/** "WO werk- en denkniveau, aantoonbaar door een afgeronde WO-master" asks for the diploma after all. */
const DIPLOMA_AFTER_ALL = /aantoonbaar door|blijkend uit|afgeronde/i;

function acceptsEquivalent(text: string, modelSays: unknown): boolean {
	if (modelSays === true) return true;
	if (!EQUIVALENT_WORDING.test(text)) return false;
	return !(/denkniveau/i.test(text) && DIPLOMA_AFTER_ALL.test(text));
}

/**
 * The model's answer as requirements this can use: known kinds only, quotes
 * that are in the posting, levels in range, a language with a code. An entry
 * that fails is dropped, not the posting.
 */
export function cleanRequirements(raw: unknown, posting: string): JobRequirement[] {
	const entries =
		raw &&
		typeof raw === 'object' &&
		Array.isArray((raw as { requirements?: unknown }).requirements)
			? ((raw as { requirements: unknown[] }).requirements as Record<string, unknown>[])
			: [];
	const kept: JobRequirement[] = [];
	const seen = new Set<string>();
	for (const entry of entries) {
		if (!entry || typeof entry !== 'object') continue;
		const kind = String(entry.kind ?? '')
			.toLowerCase()
			.replace('license', 'licence');
		const text = typeof entry.text === 'string' ? entry.text.trim().slice(0, 300) : '';
		if (!KINDS.has(kind) || !text || !quoteInPosting(text, posting)) continue;

		const max = kind === 'education' ? 8 : kind === 'language' ? 6 : 0;
		const rawLevel = typeof entry.level === 'number' ? Math.round(entry.level) : null;
		const level = rawLevel !== null && rawLevel >= 1 && rawLevel <= max ? rawLevel : null;
		const language =
			kind === 'language'
				? languageCode(typeof entry.language === 'string' ? entry.language : null)
				: null;
		if (kind === 'language' && !language) continue;
		const field = typeof entry.field === 'string' && entry.field.trim() ? entry.field.trim() : null;

		const key = `${kind}|${language ?? ''}|${squash(text)}`;
		if (seen.has(key)) continue;
		seen.add(key);
		kept.push({
			kind: kind as RequirementKind,
			text,
			required: entry.required !== false,
			allows_equivalent:
				kind === 'education'
					? acceptsEquivalent(text, entry.allows_equivalent)
					: entry.allows_equivalent === true,
			level,
			language,
			field
		});
	}
	return kept;
}

/** Record the outcome without letting a failed write fail a match. */
async function remember(jobId: number, values: Partial<typeof jobs.$inferInsert>): Promise<void> {
	try {
		await db.update(jobs).set(values).where(eq(jobs.id, jobId));
	} catch (err) {
		console.warn(`[job-requirements] could not store job ${jobId}:`, err);
	}
}

/** Whether the stored reading is of the posting as it is now. */
export function requirementsAreCurrent(job: RequirementsJob): boolean {
	return job.requirements_hash === sha256(requirementsInput(job));
}

/**
 * The posting's requirements, reading them first when they have not been read
 * from this version of it. Null when they cannot be had: no description, or a
 * failed reading. Never throws: a match without requirements is a match as it
 * was before they existed.
 *
 * `profileId` is whose call it is (the ai_chats row and its cost), not whose
 * requirements: they are the posting's and shared.
 */
export async function jobRequirements(
	job: RequirementsJob,
	profileId: number,
	opts: { charge?: boolean } = {}
): Promise<JobRequirement[] | null> {
	const posting = requirementsInput(job);
	if (!job.job_description?.trim()) return null;

	const hash = sha256(posting);
	if (job.requirements_hash === hash) {
		if (job.requirements_status === 'done') return job.requirements ?? [];
		if (job.requirements_status === 'failed') return null;
	}

	try {
		const result = await runProfileAiChat<unknown>(
			profileId,
			'extract_job_requirements',
			{ posting },
			// The prompt never mentions the profile, and the blob is 34-48k chars.
			{ profileDataFields: [], charge: opts.charge }
		);
		if (!result.success || !result.response) {
			console.warn(`[job-requirements] job ${job.id}: ${result.message}`);
			// Remembered only when the model answered and the answer was unusable.
			// A provider outage is not the posting's fault, and marking every job
			// matched during one as unreadable would leave them so for good.
			if (result.aiChatId) {
				await remember(job.id, { requirements_hash: hash, requirements_status: 'failed' });
			}
			return null;
		}
		const requirements = cleanRequirements(result.response, posting);
		await remember(job.id, {
			requirements,
			requirements_hash: hash,
			requirements_status: 'done'
		});
		return requirements;
	} catch (err) {
		console.warn(`[job-requirements] job ${job.id} failed:`, err);
		return null;
	}
}
