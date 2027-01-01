/**
 * What a feed run does when the model cannot read a posting, and when its user
 * stops it.
 *
 * Worth pinning: an unread posting used to be stored as a job without skills,
 * reported as a success and charged for, and handed to everyone who met the
 * posting later.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { LLMQuotaExceededError } from '#lib/server/llm/index.ts';

const mocks = vi.hoisted(() => ({
	hits: [] as Record<string, unknown>[],
	/** The jobs that postings have by now, by the posting's id. */
	jobsNow: [] as { jobId: number | null }[],
	parse: vi.fn(),
	upsertJob: vi.fn(),
	charge: vi.fn(),
	spendBlock: vi.fn(),
	shouldAbort: vi.fn(),
	byOwner: true,
	triggeredBy: 'user',
	find: vi.fn(),
	updateRunStatus: vi.fn(),
	itemCompleted: vi.fn(),
	itemError: vi.fn(),
	itemSkipped: vi.fn(),
	stillOpen: vi.fn(),
	restSkipped: vi.fn(),
	notes: vi.fn()
}));

vi.mock('#lib/server/db/index.ts', async () => {
	const { and, eq, inArray, sql } = await import('drizzle-orm');
	const task = {
		id: 7,
		profile_id: 101,
		skip_existing: true,
		job_platform: { id: 3, key: 'greenhouse', name: 'Greenhouse', fetch_mode: 'feed' },
		profile: { id: 101, user_id: 'user-1' }
	};
	const dbDirect = {
		query: {
			search_tasks: { findFirst: async () => task },
			search_task_runs: { findFirst: async () => ({ triggered_by: mocks.triggeredBy }) }
		},
		select: () => ({ from: () => ({ where: async () => mocks.jobsNow.splice(0, 1) }) }),
		insert: () => ({
			values: () => ({ onConflictDoNothing: () => ({ returning: async () => [{ id: 1 }] }) })
		}),
		update: () => ({ set: () => ({ where: async () => {} }) })
	};
	return { and, eq, inArray, sql, dbDirect, db: dbDirect };
});
vi.mock('#lib/server/import-tasks/stop-run.ts', () => ({
	stoppedByItsOwner: async () => mocks.byOwner,
	stoppedMessage: async (_runId: number, byUser: string) => byUser
}));
vi.mock('#lib/server/jobs/parse-job-description.ts', () => ({
	parseJobDescriptionResult: mocks.parse
}));
vi.mock('#lib/server/jobs/listed-people.ts', () => ({
	withoutListedPeopleIn: async (text: string) => text,
	withoutListedPeopleInFields: async (fields: unknown) => fields
}));
vi.mock('#lib/server/job/match-trigger.ts', () => ({ triggerMatchForImport: vi.fn() }));
vi.mock('#lib/server/billing/credits.ts', () => ({ chargeCredits: mocks.charge }));
vi.mock('#lib/server/ai-chat/utils.ts', () => ({ spendBlock: mocks.spendBlock }));
vi.mock('#lib/server/ats/still-open.ts', () => ({
	assertStillOpen: mocks.stillOpen,
	PostingClosedError: class PostingClosedError extends Error {
		message = 'Closed on the site since';
	}
}));
vi.mock('#lib/server/jobs/upsert-job.ts', () => ({ upsertJob: mocks.upsertJob }));
vi.mock('#lib/server/import-runs/run-items.ts', () => ({
	markItemCompleted: mocks.itemCompleted,
	markItemError: mocks.itemError,
	markItemSkipped: mocks.itemSkipped,
	markRemainingItemsSkipped: mocks.restSkipped
}));
vi.mock('#lib/server/import-runs/run-logger.ts', () => ({
	createRunLogger: () => ({ info: vi.fn(), warn: vi.fn(), error: vi.fn(), debug: vi.fn() })
}));
vi.mock('#lib/server/import-runs/run-log.ts', () => ({ setRunLogger: vi.fn(), log: vi.fn() }));
vi.mock('#lib/server/import-runs/run-status.ts', async (original) => ({
	...(await original<typeof import('#lib/server/import-runs/run-status.ts')>()),
	shouldAbortRun: mocks.shouldAbort,
	updateRunStatus: mocks.updateRunStatus
}));
vi.mock('#lib/server/job/preference-fit-store.ts', () => ({ readReach: async () => ({}) }));
vi.mock('#lib/server/job/match-preferences.ts', () => ({ readMatchPreferences: async () => ({}) }));
vi.mock('#lib/server/import-runs/filter-outcome.ts', () => ({ recordFilterOutcome: mocks.notes }));
vi.mock('../find-jobs.js', () => ({
	findJobs: async (_criteria: unknown, options: unknown) => {
		mocks.find(options);
		return { hits: mocks.hits, notes: ['Left out 2 jobs.'] };
	}
}));
vi.mock('../feed-query.js', () => ({
	withReach: (criteria: unknown) => criteria,
	feedCriteriaFrom: () => ({
		terms: null,
		workLocations: [],
		employmentTypes: [],
		hoursCommitments: [],
		experienceLevels: [],
		countries: [],
		unreadLocations: [],
		limit: 25
	}),
	describeCriteria: () => 'everything',
	postingToJobData: () => ({})
}));

import { PostingClosedError } from '#lib/server/ats/still-open.ts';
import { FEED_IMPORT_BASE_CREDITS, runFeedImport } from '../feed-run';

const ctx = { searchTaskId: 7, runId: 40, platformId: '3' };
const READ = { parsed: { skills_required: ['Python'] } };
const UNREADABLE = { parsed: null, failure: { message: 'no valid answer' } };

const lastStatus = () => mocks.updateRunStatus.mock.lastCall?.[1];

beforeEach(() => {
	vi.clearAllMocks();
	mocks.hits = [1, 2, 3].map((id) => ({
		id,
		job_id: null,
		title: `Job ${id}`,
		company_name: 'Acme',
		location_text: null,
		content_text: 'We build with Python.',
		source_url: `https://example.com/${id}`
	}));
	mocks.parse.mockReset().mockResolvedValue(READ);
	mocks.upsertJob.mockResolvedValue({ id: 900, created: true });
	mocks.spendBlock.mockReset().mockResolvedValue(null);
	mocks.shouldAbort.mockReset().mockResolvedValue(false);
});

describe('looking further than the filters', () => {
	it.each([
		['user', true],
		['schedule', false]
	])('is for a run a person started: %s', async (triggeredBy, mayLoosen) => {
		mocks.triggeredBy = triggeredBy;
		await runFeedImport(ctx);
		mocks.triggeredBy = 'user';
		expect(mocks.find).toHaveBeenCalledExactlyOnceWith(
			expect.objectContaining({ profileId: 101, provider: 'greenhouse', mayLoosen })
		);
	});
});

describe('what the search did besides', () => {
	it('is kept with the run', async () => {
		await runFeedImport(ctx);
		expect(mocks.notes).toHaveBeenCalledExactlyOnceWith(40, {
			applied: [],
			missed: [],
			notes: ['Left out 2 jobs.']
		});
	});
});

describe('a posting another profile took since this run began', () => {
	it('gives the job it has now, and is not read a second time', async () => {
		// Asked before a model reads it, and again once it was read.
		mocks.jobsNow = [{ jobId: 800 }, { jobId: null }, { jobId: 801 }];
		await expect(runFeedImport(ctx)).resolves.toEqual({ jobsProcessed: 3 });

		expect(mocks.itemCompleted).toHaveBeenNthCalledWith(1, 40, 1, 800, false);
		expect(mocks.parse).toHaveBeenCalledTimes(2);
		expect(mocks.upsertJob.mock.calls.map((call) => call[3])).toEqual([801, null]);
	});
});

describe('a posting that closed on the site since the sweep', () => {
	it('is skipped before a model reads it, and is not a failure', async () => {
		mocks.stillOpen.mockRejectedValueOnce(new PostingClosedError());
		await expect(runFeedImport(ctx)).resolves.toEqual({ jobsProcessed: 2 });

		expect(mocks.parse).toHaveBeenCalledTimes(2);
		expect(mocks.itemSkipped).toHaveBeenCalledExactlyOnceWith(
			40,
			1,
			'Closed on the site since',
			'https://example.com/1'
		);
		expect(mocks.itemError).not.toHaveBeenCalled();
		expect(lastStatus()).toMatchObject({ status: 'success', last_run_jobs_found: 2 });
	});
});

describe('a posting the model cannot read', () => {
	it('is not stored, and the run goes on without charging for it', async () => {
		mocks.parse.mockResolvedValueOnce(UNREADABLE);
		await expect(runFeedImport(ctx)).resolves.toEqual({ jobsProcessed: 2 });

		expect(mocks.upsertJob).toHaveBeenCalledTimes(2);
		expect(mocks.itemError).toHaveBeenCalledExactlyOnceWith(
			40,
			1,
			'The posting could not be read: no valid answer',
			'https://example.com/1'
		);
		expect(lastStatus()).toMatchObject({ status: 'partial', last_run_jobs_found: 2 });
		expect(mocks.charge.mock.calls[0][1]).toBe(FEED_IMPORT_BASE_CREDITS + 2);
	});

	it('charges nothing when no posting could be read', async () => {
		mocks.parse.mockResolvedValue(UNREADABLE);
		await expect(runFeedImport(ctx)).resolves.toEqual({ jobsProcessed: 0 });

		expect(lastStatus()).toMatchObject({
			status: 'partial',
			status_message: expect.stringContaining('None of the 3 new postings')
		});
		expect(mocks.charge).not.toHaveBeenCalled();
	});

	it('ends the run when the provider refuses calls', async () => {
		const cause = new LLMQuotaExceededError('no balance', 'groq', 'model');
		mocks.parse.mockResolvedValue({ parsed: null, failure: { message: 'failed', cause } });
		await expect(runFeedImport(ctx)).rejects.toThrow('The posting could not be read');

		expect(mocks.parse).toHaveBeenCalledOnce();
		expect(lastStatus()).toMatchObject({ status: 'error', failure_kind: 'llm_unavailable' });
		expect(mocks.restSkipped).toHaveBeenCalledOnce();
		expect(mocks.charge).not.toHaveBeenCalled();
	});

	it('ends the run when the plan is used up, and says how far it came', async () => {
		mocks.parse.mockResolvedValueOnce(READ).mockResolvedValue(UNREADABLE);
		mocks.spendBlock.mockResolvedValue("You've used up your plan for this month.");
		await expect(runFeedImport(ctx)).rejects.toThrow('used up your plan');

		expect(mocks.parse).toHaveBeenCalledTimes(2);
		expect(lastStatus()).toMatchObject({
			status: 'partial',
			status_message: "1 job imported, then stopped: You've used up your plan for this month.",
			last_run_jobs_found: 1
		});
		// The base with the job: it ended on the person's side, not on ours.
		expect(mocks.charge.mock.calls.map((call) => call[1])).toEqual([FEED_IMPORT_BASE_CREDITS + 1]);
	});
});

describe('stopping a feed run', () => {
	it('counts during the last posting too', async () => {
		// One check before each of the three postings, and the one after them.
		mocks.shouldAbort
			.mockResolvedValueOnce(false)
			.mockResolvedValueOnce(false)
			.mockResolvedValueOnce(false)
			.mockResolvedValue(true);
		await expect(runFeedImport(ctx)).rejects.toThrow('cancelled');

		expect(lastStatus()).toMatchObject({ status: 'running' });
		// Stopped at the very end, it still brought in three jobs.
		expect(mocks.charge).toHaveBeenCalledOnce();
		expect(mocks.charge.mock.calls[0][1]).toBe(FEED_IMPORT_BASE_CREDITS + 3);
	});

	it('charges nothing when it had brought in nothing yet', async () => {
		mocks.shouldAbort.mockResolvedValue(true);
		await expect(runFeedImport(ctx)).rejects.toThrow('cancelled');
		expect(mocks.charge).not.toHaveBeenCalled();
	});
});

describe('what a feed run that ends early costs', () => {
	it('is the jobs alone when somebody else stopped it', async () => {
		mocks.byOwner = false;
		mocks.shouldAbort.mockResolvedValueOnce(false).mockResolvedValue(true);
		await expect(runFeedImport(ctx)).rejects.toThrow('cancelled');
		mocks.byOwner = true;
		expect(mocks.charge.mock.calls.map((call) => call[1])).toEqual([1]);
	});

	it('is the jobs alone when the provider stopped it', async () => {
		const cause = new LLMQuotaExceededError('no balance', 'groq', 'model');
		mocks.parse
			.mockResolvedValueOnce(READ)
			.mockResolvedValue({ parsed: null, failure: { message: 'failed', cause } });
		await expect(runFeedImport(ctx)).rejects.toThrow();
		expect(mocks.charge.mock.calls.map((call) => call[1])).toEqual([1]);
	});
});
