/**
 * Before a post goes public: does it name an employer, a client or a figure?
 *
 * Private stories often name clients, internal systems and numbers that were
 * fine in interview prep and are not the applicant's to publish. This check is
 * cheap and deliberately blunt: it lists what it finds, the applicant decides.
 * It refuses nothing, because a post naming the employer it is about is
 * usually the point, and only the applicant knows which names are public.
 * See planning/BLOG.md, "Leaks about past employers".
 *
 * Pure apart from `postLeakTerms`, which reads the names off the profile.
 */

import { eq, inArray } from 'drizzle-orm';
import { dbDirect as db } from '#lib/server/db/index.ts';
import { work_experience_projects, work_experiences } from '#lib/server/db/schema.ts';

export type LeakKind = 'employer' | 'project' | 'figure';

export interface LeakFinding {
	kind: LeakKind;
	/** The text as it appears in the post. */
	match: string;
	/** A few words either side, so the applicant can find it. */
	context: string;
}

/** The names on the profile a post might not mean to publish. */
export interface LeakTerms {
	employers: string[];
	projects: string[];
}

function escapeRegExp(s: string): string {
	return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function around(text: string, index: number, length: number): string {
	const start = Math.max(0, index - 40);
	const end = Math.min(text.length, index + length + 40);
	return (
		(start > 0 ? '…' : '') +
		text.slice(start, end).replace(/\s+/g, ' ').trim() +
		(end < text.length ? '…' : '')
	);
}

/**
 * Money, percentages, and counts big enough to be a business number: "$2M",
 * "€40k", "35%", "1,200 customers", "3.5 million". Years and small counts
 * ("3 engineers", "2019") are not flagged; they are rarely confidential and
 * flagging them would bury the ones that are.
 */
const FIGURE =
	/(?:[$€£¥]\s?\d[\d,.]*\s?(?:[kKmMbB]|million|billion|thousand)?\b|\b\d[\d,.]*\s?(?:%|percent\b)|\b\d[\d,.]*\s?(?:k|K|M|bn|million|billion|thousand)\b|\b\d{1,3}(?:[,.]\d{3})+\b)/g;

/** Find what the post names that may not be the applicant's to publish. Pure. */
export function findLeaks(text: string, terms: LeakTerms): LeakFinding[] {
	const findings: LeakFinding[] = [];
	const seen = new Set<string>();
	const add = (kind: LeakKind, match: string, index: number) => {
		const key = `${kind}:${match.toLowerCase()}`;
		if (seen.has(key)) return;
		seen.add(key);
		findings.push({ kind, match, context: around(text, index, match.length) });
	};

	const named: [LeakKind, string[]][] = [
		['employer', terms.employers],
		['project', terms.projects]
	];
	for (const [kind, names] of named) {
		for (const raw of names) {
			const name = raw.trim();
			// A one- or two-letter name matches inside too many words to mean anything.
			if (name.length < 3) continue;
			const re = new RegExp(`(?<![\\p{L}\\p{N}])${escapeRegExp(name)}(?![\\p{L}\\p{N}])`, 'giu');
			const m = re.exec(text);
			if (m) add(kind, m[0], m.index);
		}
	}

	for (const m of text.matchAll(FIGURE)) {
		add('figure', m[0].trim(), m.index ?? 0);
	}
	return findings;
}

/** The employer and project names on a profile. */
export async function postLeakTerms(profileId: number): Promise<LeakTerms> {
	const roles = await db.query.work_experiences.findMany({
		where: eq(work_experiences.profile_id, profileId),
		columns: { id: true, name: true }
	});
	const projects = roles.length
		? await db.query.work_experience_projects.findMany({
				where: inArray(
					work_experience_projects.work_experience_id,
					roles.map((r) => r.id)
				),
				columns: { name: true }
			})
		: [];
	return {
		employers: [...new Set(roles.map((r) => r.name).filter(Boolean))],
		projects: [...new Set(projects.map((p) => p.name ?? '').filter(Boolean))]
	};
}
