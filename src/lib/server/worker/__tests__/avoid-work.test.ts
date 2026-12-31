import { beforeEach, expect, it, vi } from 'vitest';

type Result = { judged: number[]; failed: number[]; error: unknown };
const results: Result[] = [];
const scopes: { limit: number; except: number[] }[] = [];
const refreshed: number[][] = [];

vi.mock('#lib/server/job/avoid-work-store.ts', () => ({
	judgeAvoidedWork: async (scope: { limit: number; except: number[] }) => {
		scopes.push(scope);
		return results.shift() ?? { judged: [], failed: [], error: null };
	}
}));
vi.mock('#lib/server/job/preference-fit-store.ts', () => ({
	refreshPreferenceFit: async ({ matchIds }: { matchIds: number[] }) => refreshed.push(matchIds)
}));

const { avoidedWorkSweep } = await import('../avoid-work');

const full = Array.from({ length: 100 }, (_, i) => i + 1);
const down = (failed: number[], judged: number[] = []): Result => ({
	judged,
	failed,
	error: new Error('down')
});

beforeEach(() => {
	results.length = scopes.length = refreshed.length = 0;
	vi.spyOn(console, 'log').mockImplementation(() => {});
	vi.spyOn(console, 'error').mockImplementation(() => {});
});

it('goes on until a batch is not full, and reorders the list after each', async () => {
	results.push(
		{ judged: full, failed: [], error: null },
		{ judged: [101], failed: [], error: null }
	);
	const failure = vi.fn();
	await avoidedWorkSweep(() => true)(failure);
	expect(refreshed).toEqual([full, [101]]);
	expect(scopes).toHaveLength(2);
	expect(failure).not.toHaveBeenCalled();
});

it('stops for this round on a failure, keeping what it did get', async () => {
	results.push(down([7], full));
	const failure = vi.fn();
	await avoidedWorkSweep(() => true)(failure);
	expect(scopes).toHaveLength(1);
	expect(refreshed).toEqual([full]);
	expect(failure).toHaveBeenCalledOnce();
});

it('leaves a job alone after three failures, for an hour', async () => {
	vi.useFakeTimers({ toFake: ['Date'] });
	const sweep = avoidedWorkSweep(() => true);
	for (let i = 0; i < 3; i++) {
		results.push(down([7]));
		await sweep(vi.fn());
	}
	await sweep(vi.fn());
	vi.setSystemTime(Date.now() + 60 * 60 * 1000);
	await sweep(vi.fn());
	vi.useRealTimers();
	expect(scopes.map((s) => s.except)).toEqual([[], [], [], [7], []]);
});

it('asks nothing once the worker is stopping', async () => {
	await avoidedWorkSweep(() => false)(vi.fn());
	expect(scopes).toEqual([]);
});
