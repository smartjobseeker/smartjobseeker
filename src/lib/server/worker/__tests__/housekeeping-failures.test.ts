/**
 * A clean-up that fails is marked as failing, which is what the watchdog mails
 * the operator about. Each of these catches its own errors, so before this a
 * failed account erasure was one line in the worker's log.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { PeriodicJobs } from '../periodic-jobs.ts';
import type { WorkerRuntime } from '../runtime.ts';

const mocks = vi.hoisted(() => ({
	reap: vi.fn(),
	removalDue: vi.fn(),
	removeUnconfirmed: vi.fn(),
	unconfirmedDays: 14
}));

vi.mock('#lib/server/demo/cleanup.ts', () => ({}));
vi.mock('#lib/server/ai-chats/retention.ts', () => ({ DEFAULT_RETENTION_DAYS: 1 }));
vi.mock('#lib/server/scraper-logs/retention.ts', () => ({
	DEFAULT_RETENTION_DAYS: 1
}));
vi.mock('#lib/server/email/retention.ts', () => ({ DEFAULT_RETENTION_DAYS: 1 }));
vi.mock('#lib/server/support/retention.ts', () => ({
	DEFAULT_SUPPORT_RETENTION_DAYS: 1
}));
vi.mock('#lib/server/match-history/retention.ts', () => ({
	DEFAULT_RETENTION_DAYS: 0
}));
vi.mock('#lib/server/account/delete.ts', () => ({
	DELETION_GRACE_DAYS: 30,
	reapDeletedAccounts: mocks.reap
}));
vi.mock('#lib/server/account/unconfirmed.ts', () => ({
	removeUnconfirmedAccounts: mocks.removeUnconfirmed
}));
vi.mock('#lib/server/auth/registration.ts', () => ({
	unconfirmedAccountDays: () => mocks.unconfirmedDays
}));
vi.mock('#lib/server/jobs/retention.ts', () => ({ DEFAULT_RETENTION_DAYS: 1 }));
vi.mock('#lib/server/auth/retention.ts', () => ({}));
vi.mock('#lib/server/admin-access/retention.ts', () => ({
	adminAccessRetentionDays: () => 1
}));
vi.mock('#lib/server/contacts.ts', () => ({}));
vi.mock('#lib/server/resume/failed-upload-retention.ts', () => ({}));
vi.mock('#lib/server/jobs/apply-removals.ts', () => ({
	applyRemovals: vi.fn(),
	removalPassDue: mocks.removalDue
}));

import {
	startAccountReap,
	startPostingRemovalPass,
	startUnconfirmedAccountPrune
} from '../housekeeping.ts';

let jobs: PeriodicJobs;
let rt: WorkerRuntime;

beforeEach(() => {
	vi.useFakeTimers();
	vi.spyOn(console, 'log').mockImplementation(() => {});
	vi.spyOn(console, 'error').mockImplementation(() => {});
	jobs = new PeriodicJobs();
	rt = { periodicJobs: jobs } as unknown as WorkerRuntime;
	return () => {
		jobs.stopAll();
		vi.useRealTimers();
	};
});

describe('the account erasure sweep', () => {
	it('is failing when one account could not be erased', async () => {
		mocks.reap.mockResolvedValue({
			due: 2,
			erased: 1,
			failed: [{ accountRef: 'abc', error: 'deadlock detected' }]
		});
		await startAccountReap(rt);
		expect(jobs.failing()).toMatchObject([
			{ name: 'Account erasure', error: '1 of 2 account(s) not erased: deadlock detected' }
		]);
	});

	it('is failing when the sweep itself broke, and fine once it gets through', async () => {
		mocks.reap.mockRejectedValueOnce(new Error('no connection'));
		mocks.reap.mockResolvedValue({ due: 0, erased: 0, failed: [] });
		await startAccountReap(rt);
		expect(jobs.failing()).toMatchObject([{ error: 'no connection' }]);
		await vi.advanceTimersByTimeAsync(24 * 60 * 60 * 1000);
		expect(jobs.failing()).toEqual([]);
	});
});

describe('the removal of unconfirmed accounts', () => {
	it('is failing when one could not be removed', async () => {
		mocks.removeUnconfirmed.mockResolvedValue({
			due: 3,
			erased: 2,
			failed: [{ accountRef: 'abc', error: 'deadlock detected' }]
		});
		await startUnconfirmedAccountPrune(rt);
		expect(mocks.removeUnconfirmed).toHaveBeenCalledWith({ days: 14 });
		expect(jobs.failing()).toMatchObject([
			{ error: '1 of 3 account(s) not removed: deadlock detected' }
		]);
	});

	it('does not run with the days set to 0', async () => {
		mocks.removeUnconfirmed.mockClear();
		mocks.unconfirmedDays = 0;
		await startUnconfirmedAccountPrune(rt);
		expect(mocks.removeUnconfirmed).not.toHaveBeenCalled();
	});
});

it('the posting removal pass is still failing while it waits to try again', async () => {
	mocks.removalDue.mockRejectedValue(new Error('timeout'));
	await startPostingRemovalPass(rt);
	await vi.advanceTimersByTimeAsync(30 * 60 * 1000);
	expect(mocks.removalDue).toHaveBeenCalledOnce();
	expect(jobs.failing()).toMatchObject([{ name: 'Posting removal pass', error: 'timeout' }]);
});
