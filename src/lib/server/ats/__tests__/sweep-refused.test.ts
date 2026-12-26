/**
 * A night's sweep that the full disk refused stays reported until the boards
 * have been fetched: the ticks after the sweep hour have nothing to do, and one
 * of them passing as clean sent the operator "Cleared" for a sweep that never ran.
 */
import { beforeEach, expect, it, vi } from 'vitest';

const state = vi.hoisted(() => ({ free: 0, fetchedRecently: 0 }));

vi.mock('#lib/server/db/index.ts', () => ({
	dbDirect: {
		execute: async () => ({
			rows: [{ sweepable: 100, fetched_recently: state.fetchedRecently }]
		})
	},
	sql: Object.assign(() => ({}), { join: () => ({}) })
}));
vi.mock('#lib/server/queue/ats-board-queue.ts', () => ({
	clearFailedAtsBoardJobs: vi.fn(),
	enqueueAtsBoard: vi.fn(),
	enqueueAtsBoards: vi.fn(async () => 0),
	getAtsBoardQueueStats: async () => ({ waiting: 0, delayed: 0 })
}));
vi.mock('../sweep.js', async (original) => ({
	...(await original<typeof import('../sweep.js')>()),
	freeDiskGb: () => state.free,
	prunePostings: async () => ({ closed: 0, old: 0 }),
	loadBoardsToSweep: async () => []
}));

const { nightlySweepTick, SWEEP_HOUR_UTC } = await import('../sweep-job.js');

async function fails(hourUtc: number): Promise<boolean> {
	const failed = vi.fn();
	await nightlySweepTick(new Date(Date.UTC(2026, 10, 13, hourUtc, 7)), failed);
	return failed.mock.calls.length > 0;
}

beforeEach(async () => {
	vi.spyOn(console, 'log').mockImplementation(() => {});
	vi.spyOn(console, 'error').mockImplementation(() => {});
	Object.assign(state, { free: 500, fetchedRecently: 0 });
	await fails(SWEEP_HOUR_UTC);
});

const LATER = SWEEP_HOUR_UTC + 1;

it('reports nothing outside the sweep hour when no sweep was refused', async () => {
	expect(await fails(LATER)).toBe(false);
});

it('keeps reporting a refused sweep after the sweep hour', async () => {
	state.free = 0;
	expect(await fails(SWEEP_HOUR_UTC)).toBe(true);
	expect(await fails(LATER)).toBe(true);
});

it('stops once a later sweep goes through', async () => {
	state.free = 0;
	await fails(SWEEP_HOUR_UTC);
	state.free = 500;
	expect(await fails(SWEEP_HOUR_UTC)).toBe(false);
	expect(await fails(LATER)).toBe(false);
});

it('stops once the boards were fetched another way, such as an admin sweep', async () => {
	state.free = 0;
	await fails(SWEEP_HOUR_UTC);
	state.fetchedRecently = 90;
	expect(await fails(LATER)).toBe(false);
});
