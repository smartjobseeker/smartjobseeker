/**
 * Creating an application, and the manual job it hangs off.
 *
 * Extracted from `/applications/new`'s form action when `add_application`
 * reached MCP, for the reason `status.ts` was extracted before it: two callers
 * writing the same rows by hand is two chances to write them differently, and
 * the ways they can differ here are all invisible. The route inserted a
 * `job_importers` row and enqueued matching; a second copy that forgot either
 * would produce an application whose job never appears in /jobs and never
 * scores — with nothing failing, and the gap only visible weeks later as a job
 * that "didn't match anything".
 *
 * ## Why a job row at all, when `applications.job_id` is nullable
 *
 * It is nullable, and the one-click blank application relies on that. But the
 * title and the company live on `jobs`, not on `applications`, so an
 * application with no job is one that cannot say what it is *for*: it renders
 * as a blank line in every list. That is a fine state to pass through on the
 * way to filling it in on a page, and a poor one to create from an agent that
 * was told the company's name and had somewhere to put it.
 *
 * So: a caller that knows anything about the role gets a job, and a caller that
 * knows nothing gets the blank application the form has always made.
 */

import { dbDirect as db, inDirectTransaction } from '#lib/server/db/index.ts';
import { applications, application_status_log } from '#lib/server/db/schema.ts';
import type { ParsedJobDescription } from '#lib/server/jobs/parse-job-description.ts';
import {
	insertManualJob,
	parsePastedPosting,
	type ManualJobInput
} from '#lib/server/jobs/add-manual-job.ts';

/** What a caller can say about the role: the manual job's fields. */
export type NewApplicationJob = ManualJobInput;

export interface NewApplicationInput {
	profileId: number;
	/** Null, or every field empty, makes the blank application. */
	job?: NewApplicationJob | null;
	/**
	 * A parse the caller already ran, to fill the blanks in `job`.
	 *
	 * Passed in rather than done here so the LLM call stays visible at the call
	 * site: the form parses up front so the user can review the extracted fields
	 * and hands back what it got, and hiding a second one inside a function
	 * called `createApplication` would make the cost of creating an application
	 * depend on which caller you were.
	 */
	parsed?: ParsedJobDescription | null;
	/**
	 * Whether the caller's own fields were shown against `parsed` before they
	 * were sent.
	 *
	 * This is the difference between "they left it blank" and "they cleared it".
	 * Only the form's review step can answer it, and only it passes true —
	 * without a reviewed parse the gap-fill semantics hold: what the caller sent
	 * wins, the parser fills what is missing.
	 */
	reviewed?: boolean;
}

export interface CreatedApplication {
	applicationId: number;
	/** Null when the caller knew nothing about the role. */
	jobId: number | null;
}

/**
 * Did the caller say anything at all about the role?
 *
 * An explicit list rather than "any field is set", because two of the fields
 * cannot describe anything on their own: a form posts `salary_currency` from a
 * select that always has a value, so a blank submission carries "EUR" and would
 * read as a job under a rule that counted every field. The one-click blank
 * application is the behaviour that would have broken, silently, by acquiring
 * an untitled job.
 */
function describesAJob(job: NewApplicationJob): boolean {
	const describing = [
		job.title,
		job.company,
		job.job_poster,
		job.office_location,
		job.source_url,
		job.job_description,
		job.salary_min,
		job.salary_max,
		job.work_location,
		job.job_types,
		job.experience_levels,
		job.date_posted
	];
	return describing.some((value) =>
		Array.isArray(value) ? value.length > 0 : value !== null && value !== undefined && value !== ''
	);
}

/**
 * Parse a pasted description without letting a parse failure block creation.
 * The same function the add-job page uses (`parsePastedPosting`), under the
 * name this module's callers know.
 */
export const parseForNewApplication = parsePastedPosting;

/**
 * Create an application, with the manual job behind it where there is one.
 *
 * The status it starts in is not a parameter. Every application begins at the
 * top of the pipeline, applying / Preparing, because that is what "I am going
 * to apply for this" means, and the status log's first row
 * has to agree with the column for the history to read correctly. A caller that
 * knows the application is further along says so afterwards, through
 * `writeApplicationStatus`, which is the one writer that keeps the log and the
 * columns in step.
 *
 * All of it or none: an approved request that failed goes back to waiting, so
 * an add that broke off halfway would be there twice after the next approval.
 */
export async function createApplication(input: NewApplicationInput): Promise<CreatedApplication> {
	const { profileId, job = null, parsed = null, reviewed = false } = input;
	const now = new Date();

	return inDirectTransaction(async () => {
		const jobId =
			job && describesAJob(job)
				? await insertManualJob(profileId, job, parsed, reviewed, now)
				: null;

		const [application] = await db
			.insert(applications)
			.values({
				job_id: jobId,
				profile_id: profileId,
				status: 'applying',
				status_step: 'Preparing',
				date_created: now,
				date_updated: now,
				// application_seen_date is a Drizzle date() column (string mode).
				application_seen_date: now.toISOString().split('T')[0]
			})
			.returning({ id: applications.id });

		await db.insert(application_status_log).values({
			application: application.id,
			date_created: now,
			from_status: null,
			to_status: 'applying',
			step: 'Preparing'
		});

		return { applicationId: application.id, jobId };
	});
}
