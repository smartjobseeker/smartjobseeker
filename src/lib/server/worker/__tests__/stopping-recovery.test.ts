/** A stop nobody answered is ended here two minutes after the stop, not after the run began. */
import { beforeEach, expect, it, vi } from 'vitest';
import { getTableName } from 'drizzle-orm';

const state = vi.hoisted(() => ({
	runs: [] as Record<string, unknown>[],
	updates: [] as { table: string; values: Record<string, unknown> }[]
}));

vi.mock('#lib/server/db/index.ts', async () => ({
	...(await vi.importActual<object>('drizzle-orm')),
	dbDirect: {
		query: {
			search_task_runs: {
				findMany: async () => state.runs,
				findFirst: async () => ({ error_message: null })
			}
		},
		update: (table: never) => ({
			set: (values: Record<string, unknown>) => {
				state.updates.push({ table: getTableName(table), values });
				return { where: async () => {} };
			}
		})
	}
}));
vi.mock('#lib/server/import-tasks/auth-block.ts', () => ({ evaluateAuthBlock: vi.fn() }));
vi.mock('#lib/server/queue/scraper-queue.ts', () => ({
	getDesktopQueue: vi.fn(),
	getFeedQueue: vi.fn()
}));

import { STOP_TIMED_OUT } from '#lib/server/import-tasks/stop-run.ts';
import { recoverStoppingRuns } from '../run-recovery.ts';

const minutesAgo = (n: number) => new Date(Date.now() - n * 60_000);
/** A run that began half an hour ago and was asked to stop so many minutes ago. */
const stopping = (minutes: number) => ({
	id: 70,
	search_task_id: 5,
	started_at: minutesAgo(30),
	search_task: { id: 5, date_updated: minutesAgo(minutes) }
});

beforeEach(() => {
	vi.spyOn(console, 'log').mockImplementation(() => {});
	state.updates = [];
});

it('leaves a run to its worker that was asked to stop just now', async () => {
	state.runs = [stopping(1)];
	await recoverStoppingRuns();
	expect(state.updates).toEqual([]);
});

it('ends one that was asked two minutes ago and more', async () => {
	state.runs = [stopping(3)];
	await recoverStoppingRuns();
	expect(state.updates[0]).toMatchObject({
		table: 'search_task_runs',
		values: { status: 'cancelled', error_message: STOP_TIMED_OUT }
	});
	expect(state.updates.at(-1)).toMatchObject({
		table: 'search_tasks',
		values: { status: 'idle' }
	});
});
