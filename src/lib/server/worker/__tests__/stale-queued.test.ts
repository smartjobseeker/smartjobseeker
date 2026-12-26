import { describe, expect, it } from 'vitest';
import { queuedRunVerdict as verdict } from '../stale-queued.js';

/** A job no worker has had in hand, unless the test says otherwise. */
const queuedRunVerdict = (
	input: Omit<Parameters<typeof verdict>[0], 'pickedUpAgoMs'> & { pickedUpAgoMs?: number }
) => verdict({ pickedUpAgoMs: null, ...input });

describe('queuedRunVerdict', () => {
	it('leaves a run the worker is processing', () => {
		expect(queuedRunVerdict({ state: 'active', queueActive: 0, seenIdleBefore: true })).toBe(
			'leave'
		);
	});

	it('cancels a run whose job is gone or finished, at once', () => {
		for (const state of ['missing', 'completed', 'failed', 'unknown']) {
			expect(queuedRunVerdict({ state, queueActive: 3, seenIdleBefore: false })).toBe('cancel');
		}
	});

	it('leaves a pending run while its queue is draining', () => {
		for (const state of ['waiting', 'delayed', 'prioritized', 'waiting-children']) {
			expect(queuedRunVerdict({ state, queueActive: 1, seenIdleBefore: true })).toBe('leave');
		}
	});

	it('watches a pending run on an idle queue once, and cancels it the second time', () => {
		expect(queuedRunVerdict({ state: 'delayed', queueActive: 0, seenIdleBefore: false })).toBe(
			'watch'
		);
		expect(queuedRunVerdict({ state: 'delayed', queueActive: 0, seenIdleBefore: true })).toBe(
			'cancel'
		);
		expect(queuedRunVerdict({ state: 'waiting', queueActive: 0, seenIdleBefore: false })).toBe(
			'watch'
		);
	});

	it('leaves a run that waits for a browser somebody has open, however long that takes', () => {
		const waiting = { state: 'delayed', queueActive: 0, seenIdleBefore: true };
		expect(queuedRunVerdict({ ...waiting, pickedUpAgoMs: 15_000 })).toBe('leave');
	});

	it('still cancels one that no worker looks at any more', () => {
		const waiting = { state: 'delayed', queueActive: 0, seenIdleBefore: true };
		expect(queuedRunVerdict({ ...waiting, pickedUpAgoMs: 10 * 60_000 })).toBe('cancel');
	});
});
