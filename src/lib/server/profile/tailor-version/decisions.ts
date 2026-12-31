/**
 * What the stored match says about one job, for the resume page.
 */
import { and, eq } from 'drizzle-orm';
import { dbDirect as db } from '#lib/server/db/index.ts';
import { job_matches } from '#lib/server/db/schema.ts';
import { asStringArray } from './shared';

/**
 * Which skills the stored match credits, and how it reached each.
 *
 * `matched` matters here because the matcher is semantic and the document is
 * literal: it counts "SQL" through MySQL and PostgreSQL, so a required skill can
 * be *credited* to the applicant while the word appears nowhere on what they
 * send. Neither the exact-name join nor the score can see that on its own.
 */
export async function jobMatchRead(
	profileId: number,
	jobId: number
): Promise<{ matched: string[]; details: unknown }> {
	const match = await db.query.job_matches.findFirst({
		where: and(eq(job_matches.profile_id, profileId), eq(job_matches.job_id, jobId)),
		columns: { matched_skills: true, matched_skill_details: true }
	});
	return {
		matched: asStringArray(match?.matched_skills),
		// How each credited skill was reached, for "credited through Sentry".
		// Unvalidated json, null on rows scored before the column existed; read
		// it with provenanceFor.
		details: match?.matched_skill_details ?? null
	};
}
