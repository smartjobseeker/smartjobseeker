/**
 * A Stop holds: progress a run reports after it must not put the run back to
 * `running`, which made the run forget it was stopped.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { PgDialect } from 'drizzle-orm/pg-core';
import type { SQL } from 'drizzle-orm';

const mocks = vi.hoisted(() => ({
	runMatches: true,
	writes: [] as { data: Record<string, unknown>; where: unknown }[]
}));

vi.mock('#lib/server/db/index.ts', async () => {
	const { and, eq, notInArray, sql } = await import('drizzle-orm');
	const update = () => ({
		set: (data: Record<string, unknown>) => ({
			where: (where: unknown) => {
				mocks.writes.push({ data, where });
				return Object.assign(Promise.resolve(), {
					returning: async () => (mocks.runMatches ? [{ id: 40 }] : [])
				});
			}
		})
	});
	return { and, eq, notInArray, sql, dbDirect: { update } };
});
vi.mock('#lib/server/import-tasks/auth-block.ts', () => ({
	clearAuthBlock: vi.fn(),
	evaluateAuthBlock: vi.fn()
}));

import { getRunningStatus, importOutcomeStatus, updateRunStatus } from '../run-status';

const ctx = { searchTaskId: 7, runId: 40, platformId: '' };
const where = (i: number) => new PgDialect().sqlToQuery(mocks.writes[i].where as SQL);

beforeEach(() => {
	mocks.runMatches = true;
	mocks.writes.length = 0;
});

describe('updateRunStatus', () => {
	it.each(['running', 'blocked'] as const)(
		'writes %s only to a run nobody stopped',
		async (status) => {
			await updateRunStatus(ctx, { status, status_message: 'Working' });
			expect(where(0).sql).toContain('not in');
			expect(where(0).params).toEqual([40, 'stopping', 'cancelled']);
			expect(mocks.writes).toHaveLength(2);
		}
	);

	it('leaves the task alone too when the run was stopped', async () => {
		mocks.runMatches = false;
		await updateRunStatus(ctx, getRunningStatus('Loading next page...'));
		expect(mocks.writes).toHaveLength(1);
	});

	it('writes how a run ended whatever its status', async () => {
		await updateRunStatus(ctx, importOutcomeStatus(3));
		expect(where(0).params).toEqual([40]);
		expect(mocks.writes).toHaveLength(2);
	});
});

describe('importOutcomeStatus', () => {
	it('does not call it "nothing new" when every job failed', () => {
		expect(importOutcomeStatus(0, 4).status_message).toBe('Completed with some errors');
		expect(importOutcomeStatus(0).status_message).toBe('No new jobs found');
	});
});
