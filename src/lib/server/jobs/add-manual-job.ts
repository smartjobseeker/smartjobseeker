/**
 * A job the applicant added by hand: the row, its importer link, and its
 * place in the match queue.
 *
 * Two doors lead here. `/applications/new` (and `add_application` over MCP)
 * makes one on the way to an application; `/jobs/import/add` makes one on
 * its own, for a job the applicant is only considering. Both write the same
 * three things through `insertManualJob`, because the ways two copies could
 * differ are all invisible: a job without its importer row belongs to nobody
 * and never appears in /jobs, and one that was never queued never scores.
 *
 * Who sees it: only the profile that holds it (`job-access.ts`). Nothing
 * expires it, and the posting-removal pass leaves it alone, because it is
 * the applicant's own text (`manual-jobs.ts` owns deleting it once nobody
 * holds it). The matcher scores it even when it falls outside the profile's
 * preferences, and notes which ones (`preference_misses` on `job_matches`):
 * the applicant chose it, so leaving it unscored would read as a failed add.
 *
 * planning/ADD-JOBS-BY-HAND.md in the ops repo is the plan this is Phase 1 of.
 * Phase 2 (several postings from one paste or file) writes through it too,
 * from `add-job-batch.ts`, with a batch id so the upload can be undone.
 */

import { dbDirect as db, inDirectTransaction } from '#lib/server/db/index.ts';
import { afterCommit } from '#lib/server/db/ambient-transaction.ts';
import { job_importers, jobs } from '#lib/server/db/schema.ts';
import {
	parseJobDescription,
	type ParsedJobDescription
} from '#lib/server/jobs/parse-job-description.ts';
import { datePostedOrNull, detectPlatformId } from '#lib/server/jobs/job-fields.ts';
import { JOB_TEXT_MAX_CHARS } from '#lib/server/jobs/edit-job.ts';
import { triggerMatchForImport } from '#lib/server/job/match-trigger.ts';
import { classifyRegion } from '#lib/data/job-taxonomy.ts';
import {
	normalizeExperienceLevels,
	normalizeJobType,
	normalizeWorkLocation
} from '#lib/data/job-normalize.ts';
import { normalizeSalaryPeriod } from '#lib/salary/conversion.ts';

/**
 * What a caller can say about the role, in the shape the form's fields
 * already had. Every field is optional: this is what the caller happened to
 * know, not a record being validated.
 */
export interface ManualJobInput {
	title?: string | null;
	company?: string | null;
	job_poster?: string | null;
	office_location?: string | null;
	source_url?: string | null;
	job_description?: string | null;
	salary_min?: number | null;
	salary_max?: number | null;
	salary_currency?: string | null;
	salary_period?: string | null;
	work_location?: string[] | null;
	job_types?: string[] | null;
	experience_levels?: string[] | null;
	date_posted?: string | null;
	closes_on?: string | null;
}

/**
 * Parse a pasted posting without letting a parse failure block the add.
 *
 * Best-effort by construction: on any failure (provider error, no credits)
 * the caller stores what it was given and nothing else. Shared so every door
 * fails the same way, which is the half of this that is easy to get wrong
 * twice.
 */
export async function parsePastedPosting(
	description: string,
	opts: { profileId: number; sourceUrl?: string | null }
): Promise<ParsedJobDescription | null> {
	try {
		return await parseJobDescription(description, { ...opts, recoverHeader: true });
	} catch {
		return null;
	}
}

/**
 * Write the job and link it to the profile, both or neither, and queue its
 * match once they are there. Called inside another `inDirectTransaction`, it
 * is part of that one: a job whose application could not be written goes too.
 *
 * `parsed` fills the blanks; `reviewed` says the caller's fields were shown
 * against that parse before they were sent, so a field the user cleared
 * stays cleared instead of coming back from the parse. Only a review form
 * can say that. Without it, what the caller sent wins and the parse fills
 * what is missing.
 */
export async function insertManualJob(
	profileId: number,
	job: ManualJobInput,
	parsed: ParsedJobDescription | null,
	reviewed: boolean,
	now: Date = new Date(),
	batchId: string | null = null
): Promise<number> {
	const pick = <T>(sent: T | null | undefined, parsedValue: T | null): T | null =>
		reviewed ? (sent ?? null) : (sent ?? parsedValue);

	// A bare "Remote"/"Hybrid" typed in the location box is a work arrangement,
	// not a city: fold it into work_location rather than lose it, and leave
	// office_location for real physical locations, mirroring upsertJob's split.
	// Outside the review step the parser's dedicated `remote` field takes
	// precedence over that inference.
	const rawLocation = pick(job.office_location, parsed?.location ?? null);
	const typedArrangement = normalizeWorkLocation(rawLocation);
	const effectiveLocation = typedArrangement ? null : rawLocation;

	// Canonicalize taxonomy values even in the review path: the form posts
	// canonical values, but a hand-rolled POST and an MCP call need not.
	const workLocation = reviewed
		? normalizeWorkLocation(job.work_location?.join(',') ?? rawLocation)
		: normalizeWorkLocation(parsed?.remote ?? job.office_location ?? null);
	const jobTypes = reviewed
		? normalizeJobType(job.job_types?.join(',') ?? null)
		: normalizeJobType(parsed?.job_type ?? null);
	const experienceLevels = reviewed
		? normalizeExperienceLevels(job.experience_levels ?? null)
		: normalizeExperienceLevels(parsed?.experience_levels ?? null);

	const effectiveSalaryPeriod = pick(job.salary_period, parsed?.salary_period ?? null);
	const parsedDatePosted = parsed?.date_posted
		? parsed.date_posted.toISOString().split('T')[0]
		: null;
	const datePosted = datePostedOrNull(job.date_posted ?? null);

	// Detect the platform from whichever URL we settled on: the parser can
	// recover a job URL from the posting text when the field was left empty, so
	// this has to run after the merge.
	const effectiveSourceUrl = pick(job.source_url, parsed?.source_url ?? null);
	const platformId = await detectPlatformId(effectiveSourceUrl);

	return inDirectTransaction(async () => {
		const [created] = await db
			.insert(jobs)
			.values({
				title: pick(job.title, parsed?.title ?? null),
				company: pick(job.company, parsed?.company ?? null),
				company_description: parsed?.company_description ?? null,
				job_poster: pick(job.job_poster, parsed?.job_poster ?? null),
				office_location: effectiveLocation,
				region: classifyRegion(effectiveLocation),
				source_url: effectiveSourceUrl,
				// Keep the original paste verbatim as the description.
				job_description: job.job_description?.slice(0, JOB_TEXT_MAX_CHARS) ?? null,
				salary_min: pick(job.salary_min, parsed?.salary_min ?? null),
				salary_max: pick(job.salary_max, parsed?.salary_max ?? null),
				salary_currency: pick(job.salary_currency, parsed?.salary_currency ?? null),
				salary_period: normalizeSalaryPeriod(effectiveSalaryPeriod) || effectiveSalaryPeriod,
				salary_duration_weeks: parsed?.salary_duration_weeks ?? null,
				work_location: workLocation,
				job_types: jobTypes,
				experience_levels: experienceLevels,
				skills_required: parsed?.skills_required ?? null,
				skills_preferred: parsed?.skills_preferred ?? null,
				responsibilities: parsed?.responsibilities ?? null,
				soft_skills: parsed?.soft_skills ?? null,
				date_posted: pick(datePosted, parsedDatePosted),
				closes_on: pick(datePostedOrNull(job.closes_on ?? null), parsed?.closes_on ?? null),
				source_html_stripped: parsed?.source_html_stripped ?? null,
				ai_chat_extraction: parsed?.ai_chat_extraction ?? null,
				job_platform_id: platformId,
				created_manually: true,
				status: parsed?.status ?? 'hiring',
				date_created: now,
				date_updated: now
			})
			.returning({ id: jobs.id });

		await db
			.insert(job_importers)
			.values({ job_id: created.id, profile_id: profileId, source: 'manual', batch_id: batchId });
		await afterCommit(() => triggerMatchForImport(profileId, created.id));
		return created.id;
	});
}
