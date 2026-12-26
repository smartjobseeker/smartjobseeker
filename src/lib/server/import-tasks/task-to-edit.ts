/**
 * What an agent's change to an import task needs to know first, and the undo of
 * a task it made. Everything is held to the profile: a task of another one reads
 * as not there.
 */
import { and, eq, isNull, notExists, sql } from 'drizzle-orm';
import { dbDirect as db } from '#lib/server/db/index.ts';
import { profiles, search_task_runs, search_tasks, users } from '#lib/server/db/schema.ts';
import type { ImportTaskUser } from './outcome.ts';

/**
 * The account a profile belongs to, as the import task rules want it. Without
 * its admin rights: those need a second sign-in step, which an agent's key has
 * not been through.
 */
export async function importTaskUser(profileId: number): Promise<ImportTaskUser | null> {
	const [user] = await db
		.select({ id: users.id, is_demo: users.is_demo })
		.from(profiles)
		.innerJoin(users, eq(users.id, profiles.user_id))
		.where(eq(profiles.id, profileId));
	return user ?? null;
}

export async function readTaskToEdit(profileId: number, taskId: number) {
	const task = await db.query.search_tasks.findFirst({
		where: and(eq(search_tasks.id, taskId), eq(search_tasks.profile_id, profileId)),
		with: {
			job_platform: {
				columns: {
					id: true,
					name: true,
					fetch_mode: true,
					search_page_url: true
				}
			}
		}
	});
	if (!task) return null;
	const run = await db.query.search_task_runs.findFirst({
		where: eq(search_task_runs.search_task_id, taskId),
		columns: { id: true }
	});
	return {
		...task,
		/**
		 * Nothing has come of it yet and nothing will by itself: paused, on no
		 * schedule, never run. What it searches for is still being worked out.
		 */
		draft: !task.is_active && task.schedule_interval_hours === null && !run
	};
}

export type TaskToEdit = NonNullable<Awaited<ReturnType<typeof readTaskToEdit>>>;

/** Delete a task that is still a draft. False when it is gone, or no longer one. */
export async function deleteDraftTask(profileId: number, taskId: number): Promise<boolean> {
	const gone = await db
		.delete(search_tasks)
		.where(
			and(
				eq(search_tasks.id, taskId),
				eq(search_tasks.profile_id, profileId),
				eq(search_tasks.is_active, false),
				isNull(search_tasks.schedule_interval_hours),
				notExists(
					db
						.select({ one: sql`1` })
						.from(search_task_runs)
						.where(eq(search_task_runs.search_task_id, search_tasks.id))
				)
			)
		)
		.returning({ id: search_tasks.id });
	return gone.length > 0;
}
