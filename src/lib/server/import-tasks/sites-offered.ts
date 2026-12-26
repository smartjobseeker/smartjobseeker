/**
 * The job sites an account can make an import task for: the published ones, the
 * ones this user added, and any an existing task of this profile already points
 * at. The task form and the MCP server offer the same list.
 *
 * Ownership is `created_by_user_id`. The last clause is for a task from before
 * that column existed, so its site does not vanish from the form.
 */
import { and, asc, eq, inArray, isNotNull, or } from 'drizzle-orm';
import { dbDirect as db } from '#lib/server/db/index.ts';
import { job_platforms, search_tasks } from '#lib/server/db/schema.ts';

export async function sitesOffered(userId: string, profileId: number) {
	const used = await db
		.selectDistinct({ id: search_tasks.platform_id })
		.from(search_tasks)
		.where(and(eq(search_tasks.profile_id, profileId), isNotNull(search_tasks.platform_id)));
	const usedIds = used.map((row) => row.id).filter((id): id is number => id !== null);

	return db
		.select({
			id: job_platforms.id,
			key: job_platforms.key,
			name: job_platforms.name,
			url: job_platforms.url,
			status: job_platforms.status,
			search_page_url: job_platforms.search_page_url,
			// Whether the site asks for a sign-in, which decides a new task's
			// login mode.
			login_page_url: job_platforms.login_page_url,
			// `feed` sites search the worker's ATS corpus: no browser, device or
			// sign-in.
			fetch_mode: job_platforms.fetch_mode,
			unsupported_filters: job_platforms.unsupported_filters
		})
		.from(job_platforms)
		.where(
			or(
				eq(job_platforms.status, 'published'),
				eq(job_platforms.created_by_user_id, userId),
				usedIds.length > 0 ? inArray(job_platforms.id, usedIds) : undefined
			)
		)
		.orderBy(asc(job_platforms.id));
}
