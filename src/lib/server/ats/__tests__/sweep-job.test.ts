/**
 * The decisions of the nightly sweep and the board processor, apart from the
 * database: when a sweep is due, how boards are interleaved, how a provider is
 * paced, and how a failure classifies a board.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('#lib/server/db/index.ts', () => ({
	dbDirect: {},
	sql: Object.assign(() => ({}), { join: () => ({}) }),
	and: () => ({}),
	asc: () => ({}),
	eq: () => ({}),
	inArray: () => ({}),
	isNull: () => ({}),
	lt: () => ({}),
	ne: () => ({})
}));
vi.mock('#lib/server/queue/ats-board-queue.ts', () => ({
	clearFailedAtsBoardJobs: vi.fn(),
	enqueueAtsBoard: vi.fn(),
	enqueueAtsBoards: vi.fn(),
	getAtsBoardQueueStats: vi.fn()
}));

import {
	interleaveByProvider,
	paceProvider,
	resetPacing,
	sweepIsDue,
	SWEEP_DUE_AFTER_HOURS
} from '../sweep-job.js';
import { CLOSED_AFTER_INSTANT_429S, failuresAfter, statusAfterFailure } from '../sweep.js';
import { AtsHttpError } from '../types.js';

const at = (hourUtc: number) => new Date(Date.UTC(2026, 10, 13, hourUtc, 7));

describe('sweepIsDue', () => {
	const base = { sweepHourUtc: 2, sweepable: 12_000, fetchedRecently: 0, waiting: 0 };

	it('is due in the sweep hour when the corpus is a day old', () => {
		expect(sweepIsDue({ ...base, now: at(2) }).due).toBe(true);
	});

	it('waits for the sweep hour', () => {
		expect(sweepIsDue({ ...base, now: at(1) })).toEqual({
			due: false,
			reason: 'not the sweep hour'
		});
		expect(sweepIsDue({ ...base, now: at(3) }).due).toBe(false);
	});

	it('does not sweep twice in one night: most boards fetched today means done', () => {
		expect(sweepIsDue({ ...base, now: at(2), fetchedRecently: 11_000 }).due).toBe(false);
	});

	it('a few boards swept by hand in the afternoon do not postpone the night', () => {
		expect(sweepIsDue({ ...base, now: at(2), fetchedRecently: 40 }).due).toBe(true);
	});

	it('a few boards the last sweep never reached do not trigger a second one', () => {
		expect(sweepIsDue({ ...base, now: at(2), fetchedRecently: 11_950 }).due).toBe(false);
	});

	it('waits while the queue still holds boards', () => {
		expect(sweepIsDue({ ...base, now: at(2), waiting: 300 })).toEqual({
			due: false,
			reason: '300 boards still queued'
		});
	});

	it('is off with a negative hour, and does nothing with no boards', () => {
		expect(sweepIsDue({ ...base, now: at(2), sweepHourUtc: -1 }).due).toBe(false);
		expect(sweepIsDue({ ...base, now: at(2), sweepable: 0 }).due).toBe(false);
	});

	it('the recency window leaves slack for a slow sweep inside 24 hours', () => {
		expect(SWEEP_DUE_AFTER_HOURS).toBeLessThan(24);
		expect(SWEEP_DUE_AFTER_HOURS).toBeGreaterThan(12);
	});
});

describe('interleaveByProvider', () => {
	it('alternates providers and keeps each provider in order', () => {
		const boards = [
			{ id: 1, provider: 'greenhouse' },
			{ id: 2, provider: 'greenhouse' },
			{ id: 3, provider: 'greenhouse' },
			{ id: 4, provider: 'lever' },
			{ id: 5, provider: 'recruitee' },
			{ id: 6, provider: 'lever' }
		];
		expect(interleaveByProvider(boards).map((b) => b.id)).toEqual([1, 4, 5, 2, 6, 3]);
	});

	it('handles an empty list', () => {
		expect(interleaveByProvider([])).toEqual([]);
	});
});

describe('paceProvider', () => {
	beforeEach(() => {
		resetPacing();
		vi.useFakeTimers();
	});
	afterEach(() => vi.useRealTimers());

	it('lets the first request through and spaces the next by the provider gap', async () => {
		const first = paceProvider('recruitee', 1_000);
		await vi.runAllTimersAsync();
		expect(await first).toBe(0);
		const second = paceProvider('recruitee', 1_100);
		await vi.runAllTimersAsync();
		expect(await second).toBe(400);
	});

	it('paces providers independently', async () => {
		const a = paceProvider('greenhouse', 1_000);
		const b = paceProvider('lever', 1_000);
		await vi.runAllTimersAsync();
		expect(await a).toBe(0);
		expect(await b).toBe(0);
	});

	it('claims slots in order so three callers at once queue up behind each other', async () => {
		const waits = [
			paceProvider('ashby', 1_000),
			paceProvider('ashby', 1_000),
			paceProvider('ashby', 1_000)
		];
		await vi.runAllTimersAsync();
		expect(await Promise.all(waits)).toEqual([0, 250, 500]);
	});
});

describe('statusAfterFailure', () => {
	const http = (status: number, elapsedMs: number) =>
		new AtsHttpError('recruitee', 'acme', status, elapsedMs, null);

	it('an instant 429 on the third consecutive failure is a closed feed', () => {
		expect(statusAfterFailure(http(429, 20), CLOSED_AFTER_INSTANT_429S)).toBe('closed');
	});

	it('an instant 429 before that is throttling, and so is a slow 429 forever', () => {
		expect(statusAfterFailure(http(429, 20), CLOSED_AFTER_INSTANT_429S - 1)).toBe('throttled');
		expect(statusAfterFailure(http(429, 2_000), 10)).toBe('throttled');
	});

	it('anything else is an error that keeps the board live', () => {
		expect(statusAfterFailure(http(500, 100), 5)).toBe('error');
		expect(statusAfterFailure(new Error('socket hang up'), 5)).toBe('error');
	});
});

describe('failuresAfter', () => {
	it('counts a failed sweep once, whether or not its retry failed too', () => {
		expect(failuresAfter(0, false)).toBe(1);
		expect(failuresAfter(1, true)).toBe(1);
		expect(failuresAfter(1, false)).toBe(2);
		expect(failuresAfter(2, true)).toBe(2);
	});

	it('takes three throttled nights with a retry each to reach the closing count', () => {
		let failures = 0;
		for (let night = 1; night <= 2; night++) {
			failures = failuresAfter(failures, false);
			failures = failuresAfter(failures, true);
		}
		expect(failures).toBeLessThan(CLOSED_AFTER_INSTANT_429S);
		expect(failuresAfter(failures, false)).toBe(CLOSED_AFTER_INSTANT_429S);
	});
});
