/**
 * The match queue asks about the account before it calls the model, as the
 * matcher loop does. Tested through the queue's own processor, since leaving
 * the question out there is the mistake this guards against.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
	process: undefined as undefined | ((job: unknown) => Promise<unknown>),
	owner: { user_id: 'u1' as string | null },
	eligibility: { allowed: true } as { allowed: boolean; reason?: string },
	available: 0,
	getBalance: vi.fn(),
	calculateMatch: vi.fn(),
	checkEligibility: vi.fn(),
	upsertJobMatch: vi.fn(),
	notifyOutOfCredits: vi.fn(),
	noteUnscorable: vi.fn(),
	background: false,
	release: vi.fn()
}));

vi.mock('bullmq', () => ({
	Job: class {},
	Worker: class {
		constructor(_name: string, process: (job: unknown) => Promise<unknown>) {
			mocks.process = process;
		}
		on() {}
	}
}));
vi.mock('#lib/server/db/index.ts', () => ({
	dbDirect: {
		query: {
			jobs: { findFirst: async () => ({ id: 5, title: 'Data Engineer', date_updated: null }) },
			profiles: { findFirst: async () => mocks.owner }
		}
	},
	eq: vi.fn(),
	asc: vi.fn()
}));
vi.mock('#lib/server/job/matcher.ts', () => ({
	calculateMatch: mocks.calculateMatch,
	checkEligibility: mocks.checkEligibility,
	createIneligibleMatch: vi.fn(),
	getIneligibleUnmatchedJobs: vi.fn(),
	getMatchingConfig: async () => ({}),
	getUnmatchedJobs: vi.fn(),
	importSource: async () => 'manual',
	readStoredMatch: async () => null,
	traceMatch: (_p: number, _j: unknown, run: () => unknown) => run(),
	upsertJobMatch: mocks.upsertJobMatch
}));
vi.mock('#lib/server/job/match-utils.ts', () => ({ getExpandedProfileSkills: async () => [] }));
vi.mock('#lib/server/job/match-claim.ts', () => ({
	answeredAlready: () => false,
	claimMatch: vi.fn(),
	scoredSince: async () => false,
	stillWantsScoring: vi.fn(),
	waitForMatchClaim: async () => ({ scored: async () => {}, release: mocks.release })
}));
vi.mock('#lib/server/job/matcher-state.ts', () => ({
	setMatcherHeartbeat: vi.fn(),
	setMatcherState: vi.fn()
}));
vi.mock('#lib/server/monitoring/telemetry.ts', () => ({
	traceStep: (_n: string, _t: string, run: () => unknown) => run()
}));
vi.mock('#lib/server/monitoring/error-tracker.ts', () => ({ errorTracker: {} }));
vi.mock('#lib/server/llm/index.ts', () => ({ isFatalLLMError: vi.fn() }));
vi.mock('#lib/server/profile/export.ts', () => ({ exportProfile: vi.fn() }));
vi.mock('#lib/server/queue/redis.ts', () => ({ getRedisClient: () => ({}) }));
vi.mock('#lib/server/account/spend-eligibility.ts', () => ({
	getSpendEligibility: async () => mocks.eligibility,
	describeSpendBlock: () => 'account is suspended'
}));
vi.mock('#lib/server/billing/credits.ts', () => ({
	getBalance: mocks.getBalance,
	outOfCreditsMessage: () => "You've used up your plan"
}));
vi.mock('../unscorable-jobs.ts', async (original) => ({
	...(await original<typeof import('../unscorable-jobs.ts')>()),
	noteUnscorable: mocks.noteUnscorable
}));
vi.mock('../out-of-credits-notice.ts', () => ({ notifyOutOfCredits: mocks.notifyOutOfCredits }));

import { isBackgroundWork } from '#lib/server/llm/background-work.ts';
import { createMatchWorker } from '../matcher-loop';

const run = (data: Record<string, unknown> = {}) =>
	mocks.process!({
		id: 'match-1',
		timestamp: 0,
		data: { profileId: 12, jobId: 5, triggeredBy: 'system', ...data }
	});

describe('the match queue', () => {
	beforeEach(() => {
		vi.clearAllMocks();
		mocks.owner = { user_id: 'u1' };
		mocks.eligibility = { allowed: true };
		mocks.available = 100;
		mocks.getBalance.mockImplementation(async () => ({ available: mocks.available }));
		mocks.checkEligibility.mockReturnValue(null);
		mocks.calculateMatch.mockResolvedValue({ score: 70, skip_reason: null });
		createMatchWorker({ connection: {} } as Parameters<typeof createMatchWorker>[0]);
	});

	it('scores for an account with credits', async () => {
		await expect(run()).resolves.toEqual({ score: 70, skip_reason: null });
	});

	it('does not score without credits: no model call, no stored score, one notice', async () => {
		mocks.available = 4;
		await expect(run()).rejects.toThrow("You've used up your plan");
		expect(mocks.calculateMatch).not.toHaveBeenCalled();
		// A stored score would keep the matcher loop from taking it up later.
		expect(mocks.upsertJobMatch).not.toHaveBeenCalled();
		expect(mocks.notifyOutOfCredits).toHaveBeenCalledOnce();
		expect(mocks.release).toHaveBeenCalledOnce();
	});

	it('asks for the balance of background work, and scores as such', async () => {
		mocks.calculateMatch.mockImplementation(async () => {
			mocks.background = isBackgroundWork();
			return { score: 70, skip_reason: null };
		});
		await run();
		expect(mocks.getBalance).toHaveBeenCalledWith('u1', { background: true });
		expect(mocks.background).toBe(true);
	});

	it('remembers a posting whose scoring failed and was billed, and only that', async () => {
		mocks.calculateMatch.mockRejectedValueOnce(new Error('503 Service Unavailable'));
		await expect(run()).rejects.toThrow('503');
		expect(mocks.noteUnscorable).not.toHaveBeenCalled();

		const billed = Object.assign(new Error('cut off'), { failedAttempts: [{}] });
		mocks.calculateMatch.mockRejectedValueOnce(new Error('not scored', { cause: billed }));
		await expect(run()).rejects.toThrow('not scored');
		expect(mocks.noteUnscorable).toHaveBeenCalledExactlyOnceWith(12, 5);
	});

	it('does not score for an account that may not spend, and never reads its balance', async () => {
		mocks.eligibility = { allowed: false, reason: 'suspended' };
		await expect(run({ houseCharge: true })).rejects.toThrow('account is suspended');
		expect(mocks.calculateMatch).not.toHaveBeenCalled();
		expect(mocks.getBalance).not.toHaveBeenCalled();
	});

	it('scores what the house pays for whatever the balance', async () => {
		mocks.available = 0;
		await expect(run({ houseCharge: true })).resolves.toMatchObject({ score: 70 });
	});

	it('still files a job the preferences rule out, which costs nothing', async () => {
		mocks.available = 0;
		mocks.checkEligibility.mockReturnValue(['Wrong job type']);
		await expect(run()).resolves.toEqual({ score: 0, skip_reason: 'filtered_out' });
	});
});
