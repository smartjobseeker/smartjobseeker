/**
 * Which sites an account may point an import task at.
 *
 * `job_platforms` is one table for everyone: the sites the instance
 * publishes, and the custom sites each account adds for itself, which carry
 * their owner in `created_by_user_id`. The add-task form offers the published
 * ones, the account's own, and any site one of the profile's tasks already
 * uses (a task made before the owner column existed keeps its entry).
 *
 * The form was the only place that rule lived. The two places that accept a
 * platform id took any id that named a row, so a task could be pointed at
 * another account's custom site, or at one an admin had not published.
 *
 * An admin may pick any site: trying a site out before it is published is
 * how one gets published.
 */

import { and, eq } from 'drizzle-orm';
import { dbDirect as db } from '#lib/server/db/index.ts';
import { job_platforms, search_tasks } from '#lib/server/db/schema.ts';

export async function platformOpenTo(
	platformId: number,
	who: { userId: string; profileId: number | null; isAdmin?: boolean }
): Promise<boolean> {
	const platform = await db.query.job_platforms.findFirst({
		where: eq(job_platforms.id, platformId),
		columns: { status: true, created_by_user_id: true }
	});
	if (!platform) return false;
	if (who.isAdmin) return true;
	if (platform.status === 'published') return true;
	if (platform.created_by_user_id !== null && platform.created_by_user_id === who.userId) {
		return true;
	}
	if (who.profileId === null) return false;

	const alreadyUsed = await db.query.search_tasks.findFirst({
		where: and(
			eq(search_tasks.profile_id, who.profileId),
			eq(search_tasks.platform_id, platformId)
		),
		columns: { id: true }
	});
	return !!alreadyUsed;
}
