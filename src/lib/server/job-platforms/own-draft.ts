import { and, eq, ne } from 'drizzle-orm';
import { dbDirect as db } from '#lib/server/db/index.ts';
import { job_platforms, profiles, search_tasks } from '#lib/server/db/schema.ts';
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

/**
 * Whether this account may change the site's settings: it is its own draft, and no
 * other account has a task on it, as one that was published before can have. Their
 * imports would follow the change.
 */
export async function isTheirsAlone(
	platformId: number,
	userId: string,
	tx: Pick<typeof db, 'select'> = db
): Promise<boolean> {
	const [draft] = await tx
		.select({ id: job_platforms.id })
		.from(job_platforms)
		.where(ownDraft(platformId, userId));
	if (!draft) return false;
	const [others] = await tx
		.select({ id: search_tasks.id })
		.from(search_tasks)
		.innerJoin(profiles, eq(profiles.id, search_tasks.profile_id))
		.where(and(eq(search_tasks.platform_id, platformId), ne(profiles.user_id, userId)))
		.limit(1);
	return !others;
}
