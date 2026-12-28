/** A run whose turn has come on an account that has nothing left for it. */
import { beforeEach, expect, it, vi } from 'vitest';

const state = vi.hoisted(() => ({
	run: {} as Record<string, unknown> | undefined,
	available: 0,
	kept: [] as { id: number }[],
	end: vi.fn(),
	notify: vi.fn()
}));

vi.mock('#lib/server/db/index.ts', () => {
	const joined = { innerJoin: () => joined, where: async () => (state.run ? [state.run] : []) };
	const items = { where: () => ({ limit: async () => state.kept }) };
	return { dbDirect: { select: () => ({ from: () => ({ ...items, innerJoin: () => joined }) }) } };
});
vi.mock('#lib/server/billing/credits.ts', () => ({
	getBalance: async () => ({ available: state.available }),
	outOfCreditsMessage: () => 'The plan is used up.'
}));
vi.mock('#lib/server/worker/out-of-credits-notice.ts', () => ({
	notifyOutOfCredits: state.notify
}));
vi.mock('./cancel-waiting.ts', () => ({ endUnstartedRun: state.end }));

import { cancelUnpaidRun, MIN_RUN_CREDITS } from './unpaid-run';

const queued = { status: 'queued', taskId: 7, userId: 'user-1', isStaff: false, isAdmin: false };

beforeEach(() => {
	vi.clearAllMocks();
	state.run = queued;
	state.available = MIN_RUN_CREDITS - 1;
	state.kept = [];
});

it('is cancelled before it begins, and they are told', async () => {
	expect(await cancelUnpaidRun(40)).toBe(true);
	expect(state.end).toHaveBeenCalledExactlyOnceWith(40, 7, 'The plan is used up.');
	expect(state.notify).toHaveBeenCalledExactlyOnceWith('user-1', { available: 14 });
});

it.each([
	['there is enough left', () => (state.available = MIN_RUN_CREDITS)],
	['it had begun before a restart', () => (state.run = { ...queued, status: 'running' })],
	['it brought in jobs before a restart', () => (state.kept = [{ id: 1 }])],
	['it was stopped meanwhile', () => (state.run = { ...queued, status: 'stopping' })],
	['a member of staff started it', () => (state.run = { ...queued, isStaff: true })],
	['it is no longer there', () => (state.run = undefined)]
])('is left alone when %s', async (_what, given) => {
	given();
	expect(await cancelUnpaidRun(40)).toBe(false);
	expect(state.end).not.toHaveBeenCalled();
	expect(state.notify).not.toHaveBeenCalled();
});
