/**
 * What the job list says about the jobs that come in by themselves: a new
 * profile's first batch while it runs, and why an empty list is empty.
 */
import { beforeEach, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
	listJobs: vi.fn(),
	firstPicks: vi.fn(),
	dailyPicks: vi.fn()
}));

vi.mock('#lib/server/job/list-jobs.ts', async (original) => ({
	...(await original<typeof import('#lib/server/job/list-jobs.ts')>()),
	listJobs: mocks.listJobs
}));
vi.mock('#lib/server/job/first-picks.ts', () => ({ firstPicks: mocks.firstPicks }));
vi.mock('#lib/server/import-tasks/daily-picks.ts', () => ({ dailyPicks: mocks.dailyPicks }));
vi.mock('#lib/server/profile/thin-profile.ts', () => ({ isThinProfile: async () => false }));
vi.mock('#lib/server/job/match-utils.ts', () => ({ getProfileSkillLevels: async () => ({}) }));
vi.mock('#lib/server/db/index.ts', () => {
	const db = {
		query: { job_platforms: { findMany: async () => [] } },
		update: () => ({ set: () => ({ where: async () => {} }) })
	};
	return { db, dbDirect: db };
});

import { load } from '../+page.server';

const RUNNING = { running: { openings: 900, of: 50 }, found: 12, scored: 10 };
const cookies = { get: vi.fn(), delete: vi.fn() };

function open({ path = '/jobs', user = { id: 'owner' } as object } = {}) {
	return load({
		parent: async () => ({ selectedProfile: { id: 101 } }),
		url: new URL(`http://localhost${path}`),
		locals: { user },
		cookies,
		depends: () => {}
	} as unknown as Parameters<typeof load>[0]) as Promise<Record<string, unknown>>;
}

/** The list as it comes out of the database, with this many jobs on it. */
const listOf = (totalCount: number) =>
	mocks.listJobs.mockResolvedValue({
		jobs: [],
		matchesByJobId: {},
		savedJobIds: [],
		rejectedJobIds: [],
		foundForYouJobIds: [],
		totalCount,
		pay: null,
		markedHidden: 0
	});

beforeEach(() => {
	vi.clearAllMocks();
	listOf(0);
	mocks.firstPicks.mockResolvedValue({ running: null, found: 0, scored: 0 });
	mocks.dailyPicks.mockResolvedValue({ enabled: true, needs: 'preferences', last: null });
	cookies.get.mockReturnValue('/applications/tailored');
});

it('follows a first batch only while it runs', async () => {
	expect((await open()).firstPicks).toBeNull();
	mocks.firstPicks.mockResolvedValue(RUNNING);
	expect((await open()).firstPicks).toEqual(RUNNING);
});

it('says what the daily jobs wait for on an empty list, and looks it up only then', async () => {
	expect((await open()).dailyPicks).toEqual({ needs: 'preferences', last: null });

	mocks.dailyPicks.mockResolvedValue({ enabled: false, needs: 'preferences', last: null });
	expect((await open()).dailyPicks).toBeNull();

	mocks.dailyPicks.mockClear();
	listOf(3);
	expect((await open()).dailyPicks).toBeNull();
	expect(mocks.dailyPicks).not.toHaveBeenCalled();
});

it('finds no jobs for a demo account, and says nothing of them', async () => {
	mocks.firstPicks.mockResolvedValue(RUNNING);
	expect(await open({ user: { id: 'demo', is_demo: true } })).toMatchObject({
		firstPicks: null,
		dailyPicks: null
	});
});

it('offers a new profile the page it was on its way to, and leaves it alone otherwise', async () => {
	expect((await open()).wantedPage).toBeNull();
	expect(cookies.delete).not.toHaveBeenCalled();

	expect((await open({ path: '/jobs?sort=top&created=true' })).wantedPage).toMatchObject({
		href: '/applications/tailored'
	});
	expect(cookies.delete).toHaveBeenCalledOnce();
});
