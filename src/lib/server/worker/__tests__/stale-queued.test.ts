import { describe, expect, it } from 'vitest';
import { queuedRunVerdict } from '../stale-queued.js';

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
});
