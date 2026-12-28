/**
 * Run Items Tracker
 *
 * Tracks the individual jobs a run of a search task found.
 * Allows the dashboard to show progress and results for each job.
 */

import { and, dbDirect as db, eq, inArray, isNull, ne } from '#lib/server/db/index.ts';
import { search_task_run_items } from '#lib/server/db/schema.ts';

/** What a run item starts from: a job seen on a results page, before it is opened. */
export interface RunItemSeed {
	clickableId: number;
	title: string | null;
	company?: string | null;
	location?: string | null;
}

/**
 * Insert discovered jobs from a search page as pending items.
 *
 * Items are addressed by (run_id, position) everywhere else in this module, so
 * nothing needs the generated ids back.
 *
 * @param runId - The job search run ID
 * @param jobs - Jobs extracted from the search page
 * @param existingItemCount - Number of items already in this run (for position offset)
 */
export async function insertRunItems(
	runId: number,
	jobs: RunItemSeed[],
	existingItemCount: number = 0
): Promise<void> {
	const items = jobs.map((job, index) => ({
		run_id: runId,
		position: existingItemCount + index + 1,
		clickable_id: job.clickableId,
		title: job.title?.slice(0, 500) || null,
		company: job.company?.slice(0, 255) || null,
		location: job.location?.slice(0, 255) || null,
		status: 'pending',
		created_at: new Date()
	}));

	// Use bulk insert for efficiency
	await db.insert(search_task_run_items).values(items);
}

/**
 * The item of this attempt at `position`. A run that is tried again numbers its
 * items from 1 once more, and a completed one is what an earlier attempt brought
 * in: that stays as it is.
 */
const openItem = (runId: number, position: number) =>
	and(
		eq(search_task_run_items.run_id, runId),
		eq(search_task_run_items.position, position),
		ne(search_task_run_items.status, 'completed')
	);

/**
 * Update an item's status to "processing"
 */
export async function markItemProcessing(runId: number, position: number): Promise<void> {
	await db
		.update(search_task_run_items)
		.set({ status: 'processing' })
		.where(openItem(runId, position));
}

/** On an item that was skipped because the profile already had its job. */
export const ALREADY_IMPORTED = 'Already imported';

/** Whether this run brought the job in itself, so has it on its list already. */
async function broughtIn(runId: number, jobId: number): Promise<boolean> {
	const [item] = await db
		.select({ id: search_task_run_items.id })
		.from(search_task_run_items)
		.where(
			and(
				eq(search_task_run_items.run_id, runId),
				eq(search_task_run_items.job_id, jobId),
				eq(search_task_run_items.status, 'completed'),
				isNull(search_task_run_items.status_message)
			)
		)
		.limit(1);
	return item !== undefined;
}

/**
 * Update an item as successfully completed. One that is `alreadyHad` because this
 * run brought it in, before it was tried again, is not listed a second time.
 */
export async function markItemCompleted(
	runId: number,
	position: number,
	jobId: number,
	wasCreated: boolean,
	/** Skipped because the profile has the job from before: not charged (cloud run-charge.ts). */
	{ alreadyHad = false }: { alreadyHad?: boolean } = {}
): Promise<void> {
	if (alreadyHad && (await broughtIn(runId, jobId))) {
		await db.delete(search_task_run_items).where(openItem(runId, position));
		return;
	}
	await db
		.update(search_task_run_items)
		.set({
			status: 'completed',
			job_id: jobId,
			was_created: wasCreated,
			status_message: alreadyHad ? ALREADY_IMPORTED : null,
			processed_at: new Date()
		})
		.where(openItem(runId, position));
}

/**
 * Update an item as skipped (invalid page, expired job, etc.)
 * Pass sourceUrl when known (e.g. from a job detail page) so the user can
 * still inspect the source even though no job was created.
 */
export async function markItemSkipped(
	runId: number,
	position: number,
	reason: string,
	sourceUrl?: string | null
): Promise<void> {
	await db
		.update(search_task_run_items)
		.set({
			status: 'skipped',
			status_message: reason.length > 1000 ? reason.slice(0, 997) + '...' : reason,
			...(sourceUrl ? { source_url: sourceUrl.slice(0, 2048) } : {}),
			processed_at: new Date()
		})
		.where(openItem(runId, position));
}

/**
 * Update an item as errored
 */
export async function markItemError(
	runId: number,
	position: number,
	errorMessage: string,
	sourceUrl?: string | null
): Promise<void> {
	await db
		.update(search_task_run_items)
		.set({
			status: 'error',
			status_message:
				errorMessage.length > 1000 ? errorMessage.slice(0, 997) + '...' : errorMessage,
			...(sourceUrl ? { source_url: sourceUrl.slice(0, 2048) } : {}),
			processed_at: new Date()
		})
		.where(openItem(runId, position));
}

/**
 * Mark all remaining pending items in a run as skipped.
 * Used when a run stops early (duplicate threshold, cancellation, error).
 */
export async function markRemainingItemsSkipped(runId: number, reason: string): Promise<number> {
	const result = await db
		.update(search_task_run_items)
		.set({
			status: 'skipped',
			status_message: reason.length > 1000 ? reason.slice(0, 997) + '...' : reason,
			processed_at: new Date()
		})
		.where(
			and(
				eq(search_task_run_items.run_id, runId),
				inArray(search_task_run_items.status, ['pending', 'processing'])
			)
		);
	return result.rowCount ?? 0;
}
