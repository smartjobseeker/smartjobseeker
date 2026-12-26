/**
 * Tests for the per-device / per-sharee scrape rate budget.
 *
 * Invariants:
 *   - under all limits → allowed
 *   - device daily ceiling reached → blocked (everyone)
 *   - a run moments ago on the device → blocked on spacing
 *   - sharee daily cap reached → blocked (sharees only)
 *   - the device owner is not subject to the per-sharee cap
 */

import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { SQL } from 'drizzle-orm';
import { PgDialect } from 'drizzle-orm/pg-core';
import {
	checkDeviceRateBudget,
	DEVICE_MAX_RUNS_PER_DAY,
	SHAREE_MAX_RUNS_PER_DAY
} from '#lib/server/device-rate-budget.ts';

// db.select(...).from(...).innerJoin(...)[.innerJoin(...)].where(...)[.orderBy(...)]
// resolves to the next queued result array. One queued entry is consumed per
// db.select() call (device query first, then the optional sharee query).
let selectResults: unknown[][] = [];
let selectCallCount = 0;
let wheres: string[] = [];

function makeChain() {
	const result = selectResults.shift() ?? [];
	const chain: Record<string, unknown> = {};
	for (const m of ['from', 'innerJoin', 'where', 'orderBy']) {
		chain[m] = () => chain;
	}
	chain.where = (where: SQL) => {
		wheres.push(new PgDialect().sqlToQuery(where).sql);
		return chain;
	};
	chain.then = (resolve: (v: unknown) => unknown) => resolve(result);
	return chain;
}

vi.mock('#lib/server/db/index.ts', () => ({
	db: {
		select: () => {
			selectCallCount++;
			return makeChain();
		}
	}
}));

function runsAgo(...minutesAgo: number[]): { started_at: Date }[] {
	const now = Date.now();
	return minutesAgo.map((m) => ({
		started_at: new Date(now - m * 60 * 1000)
	}));
}

beforeEach(() => {
	selectResults = [];
	selectCallCount = 0;
	wheres = [];
});

describe('checkDeviceRateBudget', () => {
	it('allows a run when under all limits', async () => {
		selectResults = [
			runsAgo(30, 120), // device: 2 runs, last 30m ago
			[{ id: 1 }] // sharee: 1 run
		];
		const res = await checkDeviceRateBudget({
			apiKeyId: 42,
			requesterId: 'bob',
			isShared: true
		});
		expect(res.allowed).toBe(true);
	});

	it('blocks when the device hit its daily ceiling', async () => {
		selectResults = [runsAgo(...Array.from({ length: DEVICE_MAX_RUNS_PER_DAY }, (_, i) => 30 + i))];
		const res = await checkDeviceRateBudget({
			apiKeyId: 42,
			requesterId: 'bob',
			isShared: true
		});
		expect(res.allowed).toBe(false);
		expect(res.error).toMatch(/daily import limit/i);
		expect(res.reason).toBe('device_daily');
		// ceiling short-circuits before the sharee query runs
		expect(selectCallCount).toBe(1);
	});

	it('blocks on spacing when a run just happened on the device', async () => {
		selectResults = [runsAgo(1)]; // last run 1 min ago (< 3 min)
		const res = await checkDeviceRateBudget({
			apiKeyId: 42,
			requesterId: 'bob',
			isShared: true
		});
		expect(res.allowed).toBe(false);
		expect(res.error).toMatch(/wait a few minutes/i);
		expect(res.reason).toBe('device_spacing');
		// Two minutes left of the three.
		expect(Math.round((res.nextAt!.getTime() - Date.now()) / 60_000)).toBe(2);
	});

	it('spaces the next run from one that is still waiting its turn', async () => {
		selectResults = [runsAgo(-3, 1)];
		const res = await checkDeviceRateBudget({
			apiKeyId: 42,
			requesterId: 'alice',
			isShared: false
		});
		expect(res.reason).toBe('device_spacing');
		expect(Math.round((res.nextAt!.getTime() - Date.now()) / 60_000)).toBe(6);
		// Not "moments ago": nothing ran, and it is more than one run's spacing.
		expect(res.error).toContain('Other imports are waiting');
		expect(res.error).toContain('about 6 minutes');
	});

	it('counts no run that ended before it began, for the device or the sharee', async () => {
		selectResults = [[], []];
		await checkDeviceRateBudget({ apiKeyId: 42, requesterId: 'bob', isShared: true });
		expect(wheres).toHaveLength(2);
		for (const where of wheres) {
			expect(where).toContain(
				'("search_task_runs"."finished_at" is null or ' +
					'"search_task_runs"."finished_at" > "search_task_runs"."started_at")'
			);
		}
	});

	it('names the daily cap before the spacing, since waiting does not pass it', async () => {
		selectResults = [
			runsAgo(1),
			Array.from({ length: SHAREE_MAX_RUNS_PER_DAY }, (_, i) => ({ id: i }))
		];
		const res = await checkDeviceRateBudget({ apiKeyId: 42, requesterId: 'bob', isShared: true });
		expect(res.reason).toBe('sharee_daily');
	});

	it('blocks a sharee who reached their per-sharee daily cap', async () => {
		selectResults = [
			runsAgo(30, 90), // device: fine on count + spacing
			Array.from({ length: SHAREE_MAX_RUNS_PER_DAY }, (_, i) => ({ id: i }))
		];
		const res = await checkDeviceRateBudget({
			apiKeyId: 42,
			requesterId: 'bob',
			isShared: true
		});
		expect(res.allowed).toBe(false);
		expect(res.error).toMatch(/daily limit on this shared device/i);
		expect(res.reason).toBe('sharee_daily');
	});

	it('does not apply the per-sharee cap to the device owner', async () => {
		// Only the device query runs for an owner (isShared: false).
		selectResults = [runsAgo(30, 90)];
		const res = await checkDeviceRateBudget({
			apiKeyId: 42,
			requesterId: 'alice',
			isShared: false
		});
		expect(res.allowed).toBe(true);
		expect(selectCallCount).toBe(1); // no sharee query
	});
});
