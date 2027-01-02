/**
 * Who pays for what the matcher loop scores. A job we found for the profile
 * itself is free the first time, also when the loop gets to it before the match
 * queue does: with fifty of them coming in at once, it does for some. And those go on
 * when the plan is used up, where everything else waits. Run through the loop, since
 * leaving the question out there is the mistake.
 */
import { beforeEach, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
	jobs: [] as { id: number; title: string }[],
	sources: {} as Record<number, string | null>,
	stored: {} as Record<number, object | undefined>,
	available: 100,
	unmatched: vi.fn(),
	notify: vi.fn(),
	calculateMatch: vi.fn()
}));

vi.mock('#lib/server/db/index.ts', () => ({
	dbDirect: {
		query: {
			match_config: { findMany: async () => [{ profile_id: 12 }] },
			profiles: { findFirst: async () => ({ user_id: 'u1' }) },
			collected_data: { findFirst: async () => ({ date_updated: new Date() }) }
		}
	},
	and: vi.fn(),
	eq: vi.fn(),
	asc: vi.fn()
}));
vi.mock('#lib/server/job/matcher.ts', async () => ({
	calculateMatch: mocks.calculateMatch,
	checkEligibility: vi.fn(),
	createIneligibleMatch: vi.fn(),
	getIneligibleUnmatchedJobs: async () => [],
	getMatchingConfig: async () => ({ work_location: ['Remote'], job_types: ['Full-time'] }),
	getUnmatchedJobs: async (...args: unknown[]) => {
		mocks.unmatched(...args);
		return mocks.jobs;
	},
	housePays: (
		await vi.importActual<typeof import('#lib/server/job/matcher/store.ts')>(
			'#lib/server/job/matcher/store.ts'
		)
	).housePays,
	importSource: async (_profileId: number, jobId: number) => mocks.sources[jobId],
	readStoredMatch: async (_profileId: number, jobId: number) => mocks.stored[jobId],
	traceMatch: vi.fn(),
	upsertJobMatch: vi.fn()
}));
vi.mock('#lib/server/job/match-utils.ts', () => ({
	getExpandedProfileSkills: async () => ['python']
}));
vi.mock('#lib/server/job/match-claim.ts', () => ({
	answeredAlready: vi.fn(),
	claimMatch: async () => ({ scored: async () => {}, release: async () => {} }),
	scoredSince: vi.fn(),
	stillWantsScoring: () => true,
	waitForMatchClaim: vi.fn()
}));
vi.mock('#lib/server/job/matcher-state.ts', () => ({
	setMatcherHeartbeat: vi.fn(),
	setMatcherState: vi.fn()
}));
vi.mock('#lib/server/monitoring/telemetry.ts', () => ({ traceStep: vi.fn() }));
vi.mock('#lib/server/monitoring/error-tracker.ts', () => ({ errorTracker: { logError: vi.fn() } }));
vi.mock('#lib/server/llm/index.ts', () => ({ isFatalLLMError: () => false }));
vi.mock('#lib/server/profile/export.ts', () => ({
	exportProfile: async () => ({ success: true })
}));
vi.mock('#lib/server/queue/redis.ts', () => ({ getRedisClient: () => ({}) }));
vi.mock('#lib/server/account/spend-eligibility.ts', () => ({
	getSpendEligibility: async () => ({ allowed: true }),
	describeSpendBlock: vi.fn()
}));
vi.mock('#lib/server/billing/credits.ts', () => ({
	getBalance: async () => ({ available: mocks.available }),
	outOfCreditsMessage: vi.fn()
}));
vi.mock('../unscorable-jobs.ts', async (original) => ({
	...(await original<typeof import('../unscorable-jobs.ts')>()),
	noteUnscorable: vi.fn(),
	unscorableJobIds: async () => []
}));
vi.mock('../out-of-credits-notice.ts', () => ({ notifyOutOfCredits: mocks.notify }));

import { startMatcherLoop } from '../matcher-loop';

/** One pass over every profile, as the timer makes. */
const onePass = () =>
	startMatcherLoop({
		isRunning: () => true,
		periodicJobs: { start: ({ run }: { run: () => Promise<void> }) => run() }
	} as never);

beforeEach(() => {
	vi.clearAllMocks();
	mocks.available = 100;
	mocks.calculateMatch.mockResolvedValue({ score: 70, skip_reason: null });
});

/** Whether the loop asked only for the jobs we pay for. */
const askedForOurs = () => mocks.unmatched.mock.calls.map((args) => args.at(-1));

it('charges for every score but the first of a job we found for them', async () => {
	mocks.jobs = [1, 2, 3, 4].map((id) => ({ id, title: `Job ${id}` }));
	mocks.sources = { 1: 'corpus', 2: 'task', 3: 'manual', 4: 'corpus' };
	// The fourth was scored before, and is done again for a profile that changed.
	mocks.stored = { 4: { score: 55 } };

	await onePass();
	const charged = mocks.calculateMatch.mock.calls.map(([, job, , charge]) => [
		job.id,
		charge !== false
	]);
	expect(charged).toEqual([
		[1, false],
		[2, true],
		[3, true],
		[4, true]
	]);
});

it('scores only what we found for them once their plan is used up, and tells them', async () => {
	mocks.available = 0;
	mocks.jobs = [{ id: 1, title: 'Job 1' }];
	mocks.sources = { 1: 'corpus' };
	mocks.stored = {};

	await onePass();
	expect(askedForOurs()).toEqual([{ onTheHouse: true }]);
	expect(mocks.calculateMatch).toHaveBeenCalledOnce();
	expect(mocks.calculateMatch.mock.calls[0][3]).toBe(false);
	expect(mocks.notify).toHaveBeenCalledWith('u1', { available: 0 });

	mocks.available = 100;
	mocks.unmatched.mockClear();
	await onePass();
	expect(askedForOurs()).toEqual([{ onTheHouse: false }]);
});
