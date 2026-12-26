/**
 * What an agent's change to an import task needs to know first, and the undo of
 * a task it made. Everything is held to the profile: a task of another one reads
 * as not there.
 */
import { and, eq, sql } from 'drizzle-orm';
import { dbDirect as db } from '#lib/server/db/index.ts';
import {
	capability_edits,
	profiles,
	search_task_runs,
	search_tasks,
	users
} from '#lib/server/db/schema.ts';
import type { ImportTaskUser } from './outcome.ts';
import { lockTask, type TaskCondition, type TaskRow, type Tx } from './task-lock.ts';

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

/**
 * A task an agent added, and nothing has come of it yet and nothing will by
 * itself: paused, on no schedule, never run. What it searches for is still being
 * worked out, so the agent changes it without asking.
 *
 * Not one the person added. Pausing needs nobody's leave, so an agent could make
 * a draft of theirs and then change what it searches for.
 */
async function isDraft(
	task: Pick<TaskRow, 'id' | 'profile_id' | 'is_active' | 'schedule_interval_hours'>,
	from: Tx | typeof db
): Promise<boolean> {
	if (task.is_active || task.schedule_interval_hours !== null) return false;
	const [run] = await from
		.select({ id: search_task_runs.id })
		.from(search_task_runs)
		.where(eq(search_task_runs.search_task_id, task.id))
		.limit(1);
	if (run) return false;
	const [added] = await from
		.select({ id: capability_edits.id })
		.from(capability_edits)
		.where(
			and(
				eq(capability_edits.profile_id, task.profile_id),
				eq(capability_edits.capability, 'add_import_task'),
				sql`${capability_edits.target}->>'id' = ${String(task.id)}`
			)
		)
		.limit(1);
	return !!added;
}

/** For a write that is only an agent's to make while the task is a draft. */
export const stillDraft: TaskCondition = async (task, tx) =>
	(await isDraft(task, tx))
		? null
		: 'That task was started while you were changing it, so the change needs their ' +
			'approval now. Send it again.';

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
	return { ...task, draft: await isDraft(task, db) };
}

export type TaskToEdit = NonNullable<Awaited<ReturnType<typeof readTaskToEdit>>>;

/** Delete a task that is still a draft. False when it is gone, or no longer one. */
export async function deleteDraftTask(profileId: number, taskId: number): Promise<boolean> {
	return db.transaction(async (tx) => {
		const kept = await lockTask(tx, taskId, async (task) =>
			task.profile_id === profileId ? stillDraft(task, tx) : 'Not on this profile.'
		);
		if (kept) return false;
		await tx.delete(search_tasks).where(eq(search_tasks.id, taskId));
		return true;
	});
}
