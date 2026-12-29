/**
 * Tests for the rules of creating an import task.
 *
 * First the device check.
 *
 * A task can pair a credential a contact shared with one of the devices
 * (sjs-browser API keys) the user can reach. The rule is the one the PATCH
 * endpoint enforces: a shared credential only runs on a device its owner owns.
 * Create applies it quietly, dropping a device that fails it so the user can
 * re-pick one on the detail page, rather than refusing the task.
 *
 * The owner lookup used to ask `api_keys` for a `profile` relation, which it
 * lost when devices moved to user-wide ownership. Drizzle does not check `with`
 * keys against the relations, so building that query threw a TypeError and
 * every create on this path was a 500. svelte-check reported it the whole time,
 * inside the tolerated backlog. The mocks below answer with the columns the
 * real query selects, so reading a relation that is not there fails here too.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const USER = 'user-1';
const DEVICE = 9;

const mockPlatformFindFirst = vi.fn();
const mockHasDeviceAccess = vi.fn();
/** Every site there is, as the lookup by address reads them. */
const mockPlatforms = vi.fn((): Record<string, unknown>[] => []);
const mockValues = vi.fn((_values: Record<string, unknown>) => ({
	returning: () => Promise.resolve([{ id: 501 }])
}));

vi.mock('#lib/server/db/index.ts', () => {
	const handle = {
		query: {
			job_platforms: { findFirst: (...a: unknown[]) => mockPlatformFindFirst(...a) },
			users: { findFirst: async () => ({ timezone: 'Europe/Amsterdam' }) }
		},
		select: () => ({ from: () => Promise.resolve(mockPlatforms()) }),
		insert: () => ({ values: mockValues })
	};
	return { db: handle, dbDirect: handle };
});

vi.mock('drizzle-orm', () => ({
	and: (...a: unknown[]) => a,
	asc: (c: unknown) => c,
	desc: (c: unknown) => c,
	eq: (c: unknown, v: unknown) => [c, v],
	inArray: (c: unknown, v: unknown) => [c, v],
	isNotNull: (c: unknown) => c,
	or: (...a: unknown[]) => a
}));

vi.mock('#lib/server/db/schema.ts', () => ({
	api_keys: { id: 'api_keys.id' },
	job_platforms: { id: 'job_platforms.id' },
	profiles: { id: 'profiles.id' },
	search_tasks: {},
	users: { id: 'users.id' }
}));

vi.mock('#lib/server/config.ts', () => ({
	config: { localBrowserAllowed: true, defaultBrowserProvider: null }
}));
const mockPlatformOpen = vi.fn();
vi.mock('#lib/server/job-platforms/access.ts', () => ({
	platformOpenTo: (...a: unknown[]) => mockPlatformOpen(...a)
}));
vi.mock('#lib/server/device-shares.ts', () => ({
	hasDeviceAccess: (...a: unknown[]) => mockHasDeviceAccess(...a),
	listSharedWithMe: vi.fn()
}));
import { createImportTask, type NewImportTask } from './create-task.ts';

/** Creates a task on an existing platform with device 9 picked, but for what is given. */
function create(over: Partial<NewImportTask> = {}, user: object = {}) {
	return createImportTask(
		{
			site: { platformId: 7, isNew: false, url: null, name: null, loginPageUrl: null },
			searchUrl: null,
			searchTerm: null,
			searchLocation: null,
			searchPlaces: null,
			searchRemoteAnywhere: false,
			searchFilters: {},
			note: null,
			isActive: true,
			browserProvider: null,
			deviceId: DEVICE,
			maxJobs: null,
			skipFirst: null,
			stopAfterDuplicates: null,
			skipExisting: false,
			keepMinimized: true,
			scheduleIntervalHours: null,
			...over
		},
		{ user: { id: USER, ...user }, profileId: 12 }
	);
}

/** A site by its address, or a listed one with an address sent along. */
const siteWith = (over: Partial<NewImportTask['site']>): NewImportTask['site'] => ({
	platformId: 7,
	isNew: false,
	url: null,
	name: null,
	loginPageUrl: null,
	...over
});

/** The device the task was saved with. */
function savedDevice() {
	expect(mockValues).toHaveBeenCalledTimes(1);
	return mockValues.mock.calls[0][0].sjsbrowser_api_key;
}

describe('creating a task: the device a task runs on', () => {
	beforeEach(() => {
		vi.clearAllMocks();
		mockPlatformFindFirst.mockResolvedValue({ id: 7, name: 'LinkedIn', login_page_url: null });
		mockPlatformOpen.mockResolvedValue(true);
	});

	it('is one the user may use, and otherwise left open', async () => {
		mockHasDeviceAccess.mockResolvedValue(true);
		await create();
		expect(savedDevice()).toBe(DEVICE);

		mockValues.mockClear();
		mockHasDeviceAccess.mockResolvedValue(false);
		await create();
		expect(savedDevice()).toBeNull();
	});
});

it('saves no more jobs a run than one run takes', async () => {
	mockPlatformFindFirst.mockResolvedValue({ id: 7, name: 'Example Feed', fetch_mode: 'feed' });
	mockPlatformOpen.mockResolvedValue(true);
	for (const [sent, saved] of [
		[2000000, 100],
		[40, 40],
		[null, null]
	] as const) {
		mockValues.mockClear();
		await create({ maxJobs: sent });
		expect(mockValues.mock.calls[0][0].max_jobs).toBe(saved);
	}
});

/**
 * The site's id is a form field. The form offers the sites this account may
 * pick; a post can name any other.
 */
describe('creating a task: a site this account may not pick', () => {
	beforeEach(() => {
		vi.clearAllMocks();
		mockPlatformFindFirst.mockResolvedValue({
			id: 7,
			name: 'Someone else’s site',
			search_page_url: 'https://jobs.example.com/',
			login_page_url: null,
			created_by_user_id: 'someone-else'
		});
		mockHasDeviceAccess.mockResolvedValue(true);
	});

	it('is refused as a site that is not there, and nothing is saved', async () => {
		mockPlatformOpen.mockResolvedValue(false);

		const result = await create();

		expect(result).toMatchObject({ status: 400 });
		expect(mockValues).not.toHaveBeenCalled();
		expect(mockPlatformOpen).toHaveBeenCalledWith(7, expect.objectContaining({ userId: USER }));
	});
});

/**
 * A custom site is found by its address. The row carries the sign-in page the
 * import opens and signs in on, so another account's row must not answer.
 */
describe('creating a task: a site added by its address', () => {
	const site = (id: number, owner: string | null, status = 'draft') => ({
		id,
		name: `Site ${id}`,
		url: 'https://jobs.example.com',
		search_page_url: null,
		login_page_url: `https://login-${id}.example.net/`,
		created_by_user_id: owner,
		status
	});

	/** Adds jobs.example.com, and returns the rows written: a site made for it comes first. */
	async function addSite() {
		await create(
			{
				site: siteWith({
					platformId: null,
					isNew: true,
					url: 'https://jobs.example.com/search?q=dev',
					loginPageUrl: 'https://jobs.example.com/login'
				}),
				deviceId: null
			},
			{ is_admin: true }
		);
		return mockValues.mock.calls.map(([values]) => values);
	}

	beforeEach(() => {
		vi.clearAllMocks();
		// What the id path asks says yes to all: for an admin, and for a site a
		// task of this profile already uses. The lookup must not lean on it.
		mockPlatformOpen.mockResolvedValue(true);
	});

	it('does not take another account’s site and its sign-in page, used before or not', async () => {
		mockPlatforms.mockReturnValue([site(70, 'someone-else')]);

		const [platform, task] = await addSite();

		expect(platform).toMatchObject({
			login_page_url: 'https://jobs.example.com/login',
			sign_in_first: true,
			created_by_user_id: USER
		});
		expect(task.platform_id).not.toBe(70);
	});

	it('takes one’s own, wherever it stands in the list', async () => {
		mockPlatforms.mockReturnValue([site(70, 'someone-else'), site(71, USER)]);

		const rows = await addSite();

		expect(rows).toHaveLength(1);
		expect(rows[0].platform_id).toBe(71);
	});

	it('takes the published one before one’s own', async () => {
		mockPlatforms.mockReturnValue([site(71, USER), site(72, null, 'published')]);

		const rows = await addSite();

		expect(rows).toHaveLength(1);
		expect(rows[0].platform_id).toBe(72);
	});
});

/** The import opens the address in somebody else's signed-in browser, and the demo watches. */
describe('an address of a demo’s own', () => {
	beforeEach(() => {
		vi.clearAllMocks();
		mockPlatformFindFirst.mockResolvedValue({
			id: 7,
			name: 'LinkedIn',
			search_page_url: 'https://www.linkedin.com/jobs/',
			login_page_url: null,
			created_by_user_id: null
		});
		mockHasDeviceAccess.mockResolvedValue(true);
		mockPlatformOpen.mockResolvedValue(true);
	});

	const demo = { is_demo: true };

	it.each<Partial<NewImportTask>>([
		{ searchUrl: 'https://www.linkedin.com/messaging/' },
		{ site: siteWith({ platformId: null, isNew: true, url: 'https://mail.example.com/' }) },
		{ site: siteWith({ loginPageUrl: 'https://mail.example.com/' }) }
	])('refuses %j, and saves nothing', async (over) => {
		const result = await create(over, demo);

		expect(result).toMatchObject({ status: 403 });
		expect(mockValues).not.toHaveBeenCalled();
	});

	it('lets a demo pick a listed site', async () => {
		expect(await create({}, demo)).toMatchObject({ ok: true });
	});

	it('lets every other account name one', async () => {
		const own = { searchUrl: 'https://www.linkedin.com/jobs/search/?keywords=go' };
		expect(await create(own)).toMatchObject({ ok: true });
	});
});

/** It used to be one interval from now, so a weekly import first ran after a week. */
describe('the first run of a task created with a schedule', () => {
	beforeEach(() => {
		vi.clearAllMocks();
		vi.useFakeTimers({ now: new Date('2026-01-15T12:00:00Z') });
		vi.spyOn(Math, 'random').mockReturnValue(0.5);
		mockHasDeviceAccess.mockResolvedValue(true);
		mockPlatformOpen.mockResolvedValue(true);
	});
	afterEach(() => {
		vi.useRealTimers();
		vi.restoreAllMocks();
	});

	async function firstRun(fetch_mode: string, schedule: number | null) {
		mockPlatformFindFirst.mockResolvedValue({ id: 7, name: 'Example Board', fetch_mode });
		await create({ scheduleIntervalHours: schedule });
		return mockValues.mock.calls[0][0].next_scheduled_run;
	}

	it.each([24, 168])('is at the next nine o’clock, every %s hours', async (schedule) => {
		expect(await firstRun('feed', schedule)).toEqual(new Date('2026-01-16T08:00:00Z'));
	});

	it('is some time after it for a browser import', async () => {
		expect(await firstRun('browser', 24)).toEqual(new Date('2026-01-16T08:22:30Z'));
	});

	it('is not set without a schedule', async () => {
		expect(await firstRun('browser', null)).toBeNull();
	});
});
