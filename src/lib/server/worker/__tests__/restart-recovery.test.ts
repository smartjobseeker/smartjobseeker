import { describe, expect, it } from 'vitest';
import { restartVerdict } from '../restart-recovery';

describe('restartVerdict', () => {
	it('resumes a run whose job BullMQ will still run', () => {
		for (const status of ['running', 'queued', 'blocked']) {
			for (const jobState of ['active', 'waiting', 'delayed', 'prioritized']) {
				expect(restartVerdict({ status, jobState })).toBe('resume');
			}
		}
	});

	it('cancels a run whose job is gone or finished', () => {
		for (const jobState of ['missing', 'completed', 'failed', 'unknown']) {
			expect(restartVerdict({ status: 'running', jobState })).toBe('cancel');
			expect(restartVerdict({ status: 'queued', jobState })).toBe('cancel');
		}
	});

	it('cancels a run the user was stopping, whatever its job says', () => {
		expect(restartVerdict({ status: 'stopping', jobState: 'active' })).toBe('cancel');
		expect(restartVerdict({ status: 'stopping', jobState: 'waiting' })).toBe('cancel');
		expect(restartVerdict({ status: 'stopping', jobState: 'missing' })).toBe('cancel');
	});
});
