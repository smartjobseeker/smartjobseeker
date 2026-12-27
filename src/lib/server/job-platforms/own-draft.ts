import { and, eq } from 'drizzle-orm';
import { job_platforms } from '#lib/server/db/schema.ts';
import { PLATFORM_DRAFT } from '#lib/job-platforms/taxonomy.ts';

/**
 * The site, while it is still this account's own draft. In the statement that
 * writes, since an admin may publish it after it was read (SEC-066).
 */
export function ownDraft(platformId: number, userId: string) {
	return and(
		eq(job_platforms.id, platformId),
		eq(job_platforms.status, PLATFORM_DRAFT),
		eq(job_platforms.created_by_user_id, userId)
	);
}
