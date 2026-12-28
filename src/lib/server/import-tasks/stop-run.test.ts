/** A run somebody stops ends as stopped, and says so when it was the device's owner. */
import { beforeEach, expect, it, vi } from 'vitest';
import { getTableName, type SQL } from 'drizzle-orm';
import { PgDialect } from 'drizzle-orm/pg-core';

const state = vi.hoisted(() => ({
	updates: [] as { table: string; values: Record<string, unknown>; params: unknown[] }[],
	stopped: [] as { taskId: number }[],
	message: null as string | null,
	run: null as Record<string, unknown> | null
}));

vi.mock('#lib/server/db/index.ts', () => {
	const tx = {
		update: (table: never) => ({
			set: (values: Record<string, unknown>) => ({
				where: (where: SQL) => {
					const { params } = new PgDialect().sqlToQuery(where);
					state.updates.push({ table: getTableName(table), values, params });
					return { returning: async () => state.stopped };
				}
			})
		})
	};
	return {
		// No `update` outside a transaction: the two go together.
		dbDirect: {
			query: {
				search_task_runs: { findFirst: async () => state.run ?? { error_message: state.message } }
			},
			transaction: (run: (t: typeof tx) => unknown) => run(tx)
		}
	};
});

import {
	FORCE_STOPPED,
	requestRunStop,
	STOP_TIMED_OUT,
	STOPPED_BY_DEVICE_OWNER,
	STOPPED_BY_STAFF,
	STOPPED_NO_ACCESS,
	stoppedByItsOwner,
	stoppedMessage
} from './stop-run';

beforeEach(() => {
	state.updates = [];
	state.stopped = [{ taskId: 5 }];
	state.message = null;
	state.run = null;
});

it('asks the run to stop, for the worker to end it', async () => {
	expect(await requestRunStop(70, STOPPED_BY_DEVICE_OWNER)).toBe(true);
	expect(state.updates[0]).toMatchObject({
		table: 'search_task_runs',
		values: { status: 'stopping', error_message: STOPPED_BY_DEVICE_OWNER },
		params: [70, 'running', 'blocked']
	});
	expect(state.updates[1]).toMatchObject({
		table: 'search_tasks',
		values: { status: 'stopping' },
		params: [5]
	});
});

it('leaves a run alone that has ended, and its task', async () => {
	state.stopped = [];
	expect(await requestRunStop(70)).toBe(false);
	expect(state.updates).toHaveLength(1);
	expect(state.updates[0].values).toEqual({ status: 'stopping' });
});

it('keeps the reason for the final message, and nothing else that stood there', async () => {
	for (const reason of [STOPPED_BY_DEVICE_OWNER, STOPPED_NO_ACCESS, STOPPED_BY_STAFF]) {
		state.message = reason;
		expect(await stoppedMessage(70, 'Cancelled by user')).toBe(reason);
	}
	state.message = 'an older error';
	expect(await stoppedMessage(70, 'Cancelled by user')).toBe('Cancelled by user');
});

it.each([
	['Stop', 'stopping', null, true],
	['Force stop', 'cancelled', FORCE_STOPPED, true],
	['a Stop nobody answered', 'cancelled', STOP_TIMED_OUT, true],
	['the device’s owner', 'stopping', STOPPED_BY_DEVICE_OWNER, false],
	['staff', 'stopping', STOPPED_BY_STAFF, false],
	['staff, and forced after', 'cancelled', STOPPED_BY_STAFF, false],
	['a restart', 'running', null, false]
])('tells the person’s own stop: %s', async (_what, status, error_message, own) => {
	state.run = { status, error_message };
	expect(await stoppedByItsOwner(70)).toBe(own);
});
