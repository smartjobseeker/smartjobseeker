/**
 * Who pays for what the matcher loop scores. A job we found for the profile
 * itself is free the first time, also when the loop gets to it before the match
 * queue does: with fifty of them coming in at once, it does for some. Run
 * through the loop, since leaving the question out there is the mistake.
 */
import { beforeEach, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
	jobs: [] as { id: number; title: string }[],
	sources: {} as Record<number, string | null>,
	stored: {} as Record<number, object | undefined>,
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
	getUnmatchedJobs: async () => mocks.jobs,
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
	getBalance: async () => ({ available: 100 }),
	outOfCreditsMessage: vi.fn()
}));
vi.mock('../unscorable-jobs.ts', async (original) => ({
	...(await original<typeof import('../unscorable-jobs.ts')>()),
	noteUnscorable: vi.fn(),
	unscorableJobIds: async () => []
}));
vi.mock('../out-of-credits-notice.ts', () => ({ notifyOutOfCredits: vi.fn() }));

import { startMatcherLoop } from '../matcher-loop';

/** One pass over every profile, as the timer makes. */
const onePass = () =>
	startMatcherLoop({
		isRunning: () => true,
		periodicJobs: { start: ({ run }: { run: () => Promise<void> }) => run() }
	} as never);

beforeEach(() => {
	vi.clearAllMocks();
	mocks.calculateMatch.mockResolvedValue({ score: 70, skip_reason: null });
});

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
