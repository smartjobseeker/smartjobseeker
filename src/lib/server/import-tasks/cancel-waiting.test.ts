/** A run cancelled before it started: what it leaves behind for the next one. */
import { beforeEach, expect, it, vi } from 'vitest';
import { getTableName, type SQL } from 'drizzle-orm';
import { PgDialect } from 'drizzle-orm/pg-core';

const state = vi.hoisted(() => ({
	updates: [] as { table: string; values: Record<string, unknown>; params: unknown[] }[],
	run: undefined as { id: number; bullmq_job_id: string | null } | undefined,
	active: undefined as object | undefined,
	waiting: [] as { taskId: number }[],
	asked: [] as unknown[],
	order: [] as string[],
	remove: vi.fn(),
	endTurn: vi.fn()
}));
const paramsOf = (where: SQL) => new PgDialect().sqlToQuery(where).params;

vi.mock('#lib/server/db/index.ts', () => {
	const joined = {
		innerJoin: () => joined,
		where: async (where: SQL) => {
			state.asked = paramsOf(where);
			return state.waiting;
		}
	};
	return {
		dbDirect: {
			query: { search_task_runs: { findFirst: async () => state.run } },
			selectDistinct: () => ({ from: () => joined }),
			update: (table: never) => ({
				set: (values: Record<string, unknown>) => ({
					where: async (where: SQL) => {
						state.updates.push({ table: getTableName(table), values, params: paramsOf(where) });
					}
				})
			})
		}
	};
});
vi.mock('#lib/server/queue/scraper-queue.ts', () => ({
	removeWaitingJob: state.remove,
	getActiveJobForSearch: async () => state.active
}));
vi.mock('#lib/server/tunnel-control.ts', () => ({ endDeviceTurn: state.endTurn }));

import { endDeviceUse } from '../device-use';
import { cancelWaitingRun } from './cancel-waiting';
import { STOPPED_NO_ACCESS } from './stop-run';

beforeEach(() => {
	state.updates = [];
	state.run = { id: 70, bullmq_job_id: 'scrape-5-70' };
	state.active = undefined;
	state.waiting = [];
	state.order = [];
	state.remove.mockReset().mockImplementation(async (taskId: number) => {
		state.order.push(`cancel ${taskId}`);
		return true;
	});
	state.endTurn.mockReset().mockImplementation(async () => {
		state.order.push('end turn');
	});
});

it('ends a waiting run the moment it began, so its planned start holds up nothing', async () => {
	expect(await cancelWaitingRun(5, 'Cancelled before start')).toBe(true);
	const [run, task] = state.updates;
	expect(run).toMatchObject({
		table: 'search_task_runs',
		values: { status: 'cancelled', error_message: 'Cancelled before start' },
		params: [70]
	});
	const { started_at, finished_at } = run.values as Record<string, Date>;
	expect(started_at.getTime()).toBe(finished_at.getTime());
	expect(started_at.getTime()).toBeLessThanOrEqual(Date.now());
	expect(task).toMatchObject({ table: 'search_tasks', values: { status: 'idle' }, params: [5] });
});

it('leaves a run alone that has started', async () => {
	state.remove.mockResolvedValue(false);
	state.active = {};
	expect(await cancelWaitingRun(5, 'Cancelled before start')).toBe(false);
	expect(state.updates).toEqual([]);
});

it('ends a run whose job the queue lost, which would keep the task from starting again', async () => {
	state.remove.mockResolvedValue(false);
	expect(await cancelWaitingRun(5, 'Cancelled before start')).toBe(true);
	expect(state.updates[0]).toMatchObject({ values: { status: 'cancelled' }, params: [70] });
});

it('leaves a run alone whose job is about to be added, and a task without a run', async () => {
	state.remove.mockResolvedValue(false);
	state.run = { id: 70, bullmq_job_id: null };
	expect(await cancelWaitingRun(5, 'Cancelled before start')).toBe(false);
	state.run = undefined;
	expect(await cancelWaitingRun(5, 'Cancelled before start')).toBe(false);
	expect(state.updates).toEqual([]);
});

it('cancels all a person has waiting on a device they lose, before what runs there', async () => {
	state.waiting = [{ taskId: 5 }, { taskId: 6 }];
	await endDeviceUse(12, 'friend');
	expect(state.asked).toEqual([12, 'queued', 'friend']);
	expect(state.order).toEqual(['cancel 5', 'cancel 6', 'end turn']);
	expect(state.endTurn).toHaveBeenCalledWith(12, 'friend');
	expect(state.updates[0].values.error_message).toBe(STOPPED_NO_ACCESS);
});

it('still closes what they have open when the queue is out of reach', async () => {
	vi.spyOn(console, 'warn').mockImplementation(() => {});
	state.waiting = [{ taskId: 5 }];
	state.remove.mockRejectedValue(new Error('redis is gone'));
	await expect(endDeviceUse(12, 'friend')).resolves.toBeUndefined();
	expect(state.endTurn).toHaveBeenCalled();
});

it('ends the turn on the device even when the queue never answers', async () => {
	vi.useFakeTimers();
	try {
		state.waiting = [{ taskId: 7 }];
		state.remove.mockReturnValue(new Promise(() => {}));
		const ended = endDeviceUse(9, 'user-1');
		await vi.advanceTimersByTimeAsync(5000);
		await ended;
		expect(state.endTurn).toHaveBeenCalledWith(9, 'user-1');
	} finally {
		vi.useRealTimers();
	}
});
