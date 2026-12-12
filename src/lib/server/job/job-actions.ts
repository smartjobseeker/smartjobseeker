import { fail } from '@sveltejs/kit';
import { dbDirect as db, queryRaw, sql } from '#lib/server/db/index.ts';
import { eq, and } from 'drizzle-orm';
import { job_statuses } from '#lib/server/db/schema.ts';
import { profileMaySeeJob } from '#lib/server/jobs/job-access.ts';

/**
 * Shared form action handlers for save/unsave/reject/unreject job statuses.
 * Uses the job_statuses table (separate from AI match scoring in job_matches).
 *
 * The job id is a form field, so saving and dismissing ask what every list
 * asks: may this profile see the job (jobs/job-access.ts). A job it may not
 * see answers like one that is not there.
 */

export async function saveJob(profileId: number, jobId: number) {
	if (!(await profileMaySeeJob(jobId, profileId))) return fail(404, { error: 'Job not found' });

	const now = new Date();
	await queryRaw(sql`
    INSERT INTO job_statuses (profile_id, job_id, status, date_created, date_updated)
    VALUES (${profileId}, ${jobId}, 'saved', ${now}, ${now})
    ON CONFLICT (profile_id, job_id)
    DO UPDATE SET status = 'saved', date_updated = ${now}
  `);

	return { success: true, action: 'saved', jobId };
}

export async function unsaveJob(profileId: number, jobId: number) {
	await db
		.delete(job_statuses)
		.where(and(eq(job_statuses.profile_id, profileId), eq(job_statuses.job_id, jobId)));

	return { success: true, action: 'unsaved', jobId };
}

export async function rejectJob(profileId: number, jobId: number) {
	if (!(await profileMaySeeJob(jobId, profileId))) return fail(404, { error: 'Job not found' });

	const now = new Date();
	await queryRaw(sql`
    INSERT INTO job_statuses (profile_id, job_id, status, date_created, date_updated)
    VALUES (${profileId}, ${jobId}, 'rejected', ${now}, ${now})
    ON CONFLICT (profile_id, job_id)
    DO UPDATE SET status = 'rejected', date_updated = ${now}
  `);

	return { success: true, action: 'rejected', jobId };
}

export async function unrejectJob(profileId: number, jobId: number) {
	await db
		.delete(job_statuses)
		.where(and(eq(job_statuses.profile_id, profileId), eq(job_statuses.job_id, jobId)));

	return { success: true, action: 'unrejected', jobId };
}
