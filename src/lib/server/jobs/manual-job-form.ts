/**
 * Reading the paste-and-review job form: `PastedJobForm.svelte`, posted to
 * `/applications/new` and to `/jobs/import/add`.
 *
 * Both actions read the same field names and the same parse token, and the
 * token is the subtle part: it decides whether the fields the user sent are
 * authoritative or gaps for the parse to fill. Written once so the two
 * doors cannot drift on it.
 */

import type { ParsedJobDescription } from '#lib/server/jobs/parse-job-description.ts';
import { parseCacheKey, recallParse } from '#lib/server/jobs/parse-cache.ts';
import { parseIntOrNull, strArrayOrNull, strOrNull } from '#lib/server/jobs/job-fields.ts';
import { parsePastedPosting, type ManualJobInput } from '#lib/server/jobs/add-manual-job.ts';

export interface ManualJobForm {
	job: ManualJobInput;
	/** Whether any field describes the job at all. */
	hasJobDetails: boolean;
	/** The extraction to fill the blanks with, or null. */
	parsed: ParsedJobDescription | null;
	/** Whether the fields were shown against `parsed` before they were sent. */
	reviewed: boolean;
}

/** The job fields as posted, coerced. No parse yet. */
export function readManualJobFields(formData: FormData): ManualJobInput {
	return {
		title: strOrNull(formData.get('title')),
		company: strOrNull(formData.get('company')),
		job_poster: strOrNull(formData.get('job_poster')),
		office_location: strOrNull(formData.get('office_location')),
		source_url: strOrNull(formData.get('source_url')),
		job_description: strOrNull(formData.get('job_description')),
		salary_min: parseIntOrNull(formData.get('salary_min')),
		salary_max: parseIntOrNull(formData.get('salary_max')),
		salary_currency: strOrNull(formData.get('salary_currency')),
		salary_period: strOrNull(formData.get('salary_period')),
		work_location: strArrayOrNull(formData.getAll('work_location')),
		job_types: strArrayOrNull(formData.getAll('job_types')),
		experience_levels: strArrayOrNull(formData.getAll('experience_levels')),
		date_posted: strOrNull(formData.get('date_posted')),
		closes_on: strOrNull(formData.get('closes_on'))
	};
}

/**
 * Any field that describes the job. Currency and period are left out: both
 * post from inputs that can carry a value with nothing else filled in, and
 * alone they describe nothing.
 */
function describesTheJob(job: ManualJobInput): boolean {
	return !!(
		job.title ||
		job.company ||
		job.job_poster ||
		job.office_location ||
		job.source_url ||
		job.job_description ||
		job.salary_min ||
		job.salary_max ||
		job.work_location ||
		job.job_types ||
		job.experience_levels ||
		job.date_posted ||
		job.closes_on
	);
}

/**
 * The fields, and the parse to fill their blanks with.
 *
 * The page parses up front (POST /api/jobs/parse-description) so the user can
 * review the extracted fields, and hands back the token it got. The token is a
 * hash of the parsed text, so it only resolves while the description is
 * unchanged: editing it in the review step invalidates the token and this
 * parses again. So does a cache entry that has aged out, which recovers the
 * structured fields the form doesn't show (skills, responsibilities, company
 * description).
 *
 * Best-effort throughout: on any failure (LLM error, no credits) `parsed` is
 * null and only what the user typed is stored, so adding is never blocked.
 */
export async function readManualJobForm(
	formData: FormData,
	profileId: number
): Promise<ManualJobForm> {
	const job = readManualJobFields(formData);
	const hasJobDetails = describesTheJob(job);
	const parseToken = strOrNull(formData.get('parse_token'));
	const parseFailed = formData.get('parse_failed') === '1';

	let parsed: ParsedJobDescription | null = null;
	let reviewed = false;
	if (hasJobDetails && job.job_description) {
		reviewed = parseToken === parseCacheKey(profileId, job.job_description);
		if (reviewed && parseToken) parsed = recallParse(parseToken);
		// `parse_failed` means extraction already ran on this paste and came
		// back empty: don't spend a second call to fail the same way.
		if (!parsed && !parseFailed) {
			parsed = await parsePastedPosting(job.job_description, {
				profileId,
				sourceUrl: job.source_url
			});
		}
	}

	return { job, hasJobDetails, parsed, reviewed };
}
