/**
 * What an import needs left on its account, asked again when a run that waited
 * is about to begin. A set of imports started together is let in on one balance,
 * and the first ones may have used it up by the time the last has its turn.
 *
 * Loaded by the worker, so nothing here may reach for SvelteKit.
 */
import { and, eq } from 'drizzle-orm';
import { dbDirect as db } from '#lib/server/db/index.ts';
import {
	profiles,
	search_task_run_items,
	search_task_runs,
	search_tasks,
	users
} from '#lib/server/db/schema.ts';
import { getBalance, outOfCreditsMessage } from '#lib/server/billing/credits.ts';
import { notifyOutOfCredits } from '#lib/server/worker/out-of-credits-notice.ts';
import { endUnstartedRun } from './cancel-waiting.ts';

/** What a minimal import costs. The worker charges the real amount afterwards. */
export const MIN_RUN_CREDITS = 15;

/**
 * Cancel a run its account can no longer pay for, before it begins. True when it
 * was cancelled. A run that brought in jobs before (a worker restart hands it out
 * again, and may just have charged those) goes on, and staff are not held to a
 * balance, as when they start one.
 */
export async function cancelUnpaidRun(runId: number): Promise<boolean> {
	const [run] = await db
		.select({
			status: search_task_runs.status,
			taskId: search_task_runs.search_task_id,
			userId: users.id,
			isStaff: users.is_staff,
			isAdmin: users.is_admin
		})
		.from(search_task_runs)
		.innerJoin(search_tasks, eq(search_tasks.id, search_task_runs.search_task_id))
		.innerJoin(profiles, eq(profiles.id, search_tasks.profile_id))
		.innerJoin(users, eq(users.id, profiles.user_id))
		.where(eq(search_task_runs.id, runId));
	if (!run || run.status !== 'queued' || run.isStaff || run.isAdmin) return false;

	const balance = await getBalance(run.userId, { background: true });
	if (balance.available >= MIN_RUN_CREDITS) return false;

	const [kept] = await db
		.select({ id: search_task_run_items.id })
		.from(search_task_run_items)
		.where(
			and(eq(search_task_run_items.run_id, runId), eq(search_task_run_items.status, 'completed'))
		)
		.limit(1);
	if (kept) return false;

	await endUnstartedRun(runId, run.taskId, outOfCreditsMessage(balance));
	await notifyOutOfCredits(run.userId, balance);
	return true;
}
