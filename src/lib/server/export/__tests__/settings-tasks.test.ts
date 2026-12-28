/**
 * The search tasks in a settings file, held to what the task forms take: a
 * person can edit the file, and a real browser opens what its tasks name.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const platforms = [
	{ id: 1, key: 'jobboard', fetch_mode: 'browser' },
	{ id: 2, key: 'someone-elses', fetch_mode: 'browser' }
];
let isAdmin = false;
let demo: { is_demo?: boolean; is_demo_template?: boolean } = {};
const inserted: Record<string, unknown>[] = [];
const events: string[] = [];

vi.mock('#lib/server/db/index.ts', async () => {
	const { job_platforms } = await vi.importActual<typeof import('#lib/server/db/schema.ts')>(
		'#lib/server/db/schema.ts'
	);
	const tx = {
		insert: () => ({ values: async (row: Record<string, unknown>) => void inserted.push(row) }),
		// The tasks a file replaces, locked and asked about: `task-lock-db.test.ts`.
		select: () => ({
			from: () => ({ where: () => ({ orderBy: () => ({ for: async () => [] }) }) })
		}),
		delete: () => ({
			where: () => ({
				returning: async () => {
					events.push('delete');
					return [{ id: 9 }];
				}
			})
		})
	};
	const rows = (table: unknown) => (table === job_platforms ? platforms : []);
	return {
		db: {},
		dbDirect: {
			select: () => ({
				from: (table: unknown) => ({
					where: () => Object.assign(Promise.resolve(rows(table)), { orderBy: async () => [] })
				})
			}),
			query: { users: { findFirst: async () => ({ is_admin: isAdmin, ...demo }) } },
			transaction: async (work: (t: unknown) => Promise<void>) => work(tx)
		}
	};
});

const openTo = vi.fn();
vi.mock('#lib/server/job-platforms/access.ts', () => ({
	platformOpenTo: async (id: number, who: unknown) => {
		events.push('ask');
		return openTo(id, who);
	}
}));
const config = vi.hoisted(() => ({ localBrowserAllowed: false }));
vi.mock('#lib/server/config.ts', () => ({ config }));

const localeFor = vi.fn();
vi.mock('#lib/server/sjs-browser-locale.ts', () => ({
	deviceLocaleFor: (...who: unknown[]) => localeFor(...who)
}));

const { importSettings } = await import('../settings-import');
type SettingsFile = Parameters<typeof importSettings>[2];

function importTasks(tasks: Record<string, unknown>[], options = {}) {
	const file = {
		version: '1.0',
		exported_at: '2026-12-20T10:00:00Z',
		scope: 'settings',
		search_tasks: tasks.map((t) => ({ platform_key: 'jobboard', search_url: null, ...t }))
	} as unknown as SettingsFile;
	return importSettings(12, 'user-1', file, {
		replaceExistingTasks: false,
		applyMatchConfig: false,
		applyEmailDigest: false,
		applySalary: false,
		applyDirectives: false,
		...options
	});
}

beforeEach(() => {
	inserted.length = 0;
	events.length = 0;
	isAdmin = false;
	demo = {};
	config.localBrowserAllowed = false;
	localeFor.mockReset().mockResolvedValue({ timezone: 'Europe/Amsterdam', languages: [] });
	openTo.mockReset().mockImplementation(async (id: number) => id === 1);
});

describe('the address of an imported task', () => {
	it.each([
		'http://localhost:5432/',
		'http://169.254.169.254/latest/meta-data',
		'http://192.168.1.10/',
		'http://database/',
		'file:///etc/passwd',
		'not an address'
	])('leaves out the task with %s, and says so', async (search_url) => {
		const summary = await importTasks([{ search_url }, { search_url: null }]);
		expect(summary).toMatchObject({ tasksInserted: 1, tasksSkippedUrl: [search_url] });
		expect(inserted).toEqual([expect.objectContaining({ search_url: null })]);
	});

	it('is kept when it is on the internet', async () => {
		const search_url = 'https://jobs.example.com/search?q=react';
		expect((await importTasks([{ search_url }])).tasksSkippedUrl).toEqual([]);
		expect(inserted[0]).toMatchObject({ search_url, platform_id: 1 });
	});

	it('is refused from a file in a demo, and kept in the copy the app makes for one', async () => {
		demo = { is_demo: true };
		const search_url = 'https://jobs.example.com/search?q=react';
		const summary = await importTasks([{ search_url }, { search_url: null }]);
		expect(summary).toMatchObject({ tasksInserted: 1, tasksSkippedUrl: [search_url] });
		expect((await importTasks([{ search_url }], { anySite: true })).tasksSkippedUrl).toEqual([]);
	});
});

describe('the limits of an imported task', () => {
	const limits = { max_jobs: 50, skip_first: 2, stop_after_duplicates: 5, login_mode: 'manual' };

	it('are kept when the task page takes them', async () => {
		await importTasks([limits]);
		expect(inserted[0]).toMatchObject(limits);
	});

	it.each([
		['max_jobs', -1],
		['skip_first', 0],
		['stop_after_duplicates', 'many'],
		['login_mode', 'anything']
	])('leave %s to its default for %j', async (key, value) => {
		await importTasks([{ ...limits, [key]: value }]);
		expect(inserted[0]).toMatchObject({ ...limits, [key]: undefined });
	});
});

describe('the browser of an imported task', () => {
	const provider = async (browser_provider: unknown) => {
		await importTasks([{ browser_provider }]);
		return inserted.at(-1)?.browser_provider;
	};

	it('is one the task form offers, or the choice of the server', async () => {
		expect(await provider('tunnel')).toBe('tunnel');
		expect(await provider('anything')).toBeNull();
		expect(await provider({ local: true })).toBeNull();
		expect(await provider(null)).toBeNull();
	});

	it('is the local one only where the server allows it', async () => {
		expect(await provider('local')).toBeNull();
		config.localBrowserAllowed = true;
		expect(await provider('local')).toBe('local');
	});
});

describe('the site of an imported task', () => {
	const both = [{}, { platform_key: 'someone-elses' }];

	it('is one this account may pick', async () => {
		const summary = await importTasks(both);
		expect(summary).toMatchObject({
			tasksInserted: 1,
			tasksSkippedUnknownPlatform: ['someone-elses']
		});
		expect(inserted.map((t) => t.platform_id)).toEqual([1]);
		expect(openTo).toHaveBeenCalledWith(2, { userId: 'user-1', profileId: 12, isAdmin: false });
	});

	it('is asked about as an admin for an admin', async () => {
		isAdmin = true;
		await importTasks(both);
		expect(openTo).toHaveBeenCalledWith(2, { userId: 'user-1', profileId: 12, isAdmin: true });
	});

	it('is asked about while the tasks it replaces are still there', async () => {
		await importTasks(both, { replaceExistingTasks: true });
		expect(events).toEqual(['ask', 'ask', 'delete']);
	});

	it('is any site for a copy the app makes itself', async () => {
		expect((await importTasks(both, { anySite: true })).tasksInserted).toBe(2);
		expect(openTo).not.toHaveBeenCalled();
	});
});

describe('the schedule of an imported task', () => {
	beforeEach(() => {
		vi.useFakeTimers({ now: new Date('2026-12-20T10:00:00Z') });
		vi.spyOn(Math, 'random').mockReturnValue(0);
	});
	afterEach(() => {
		vi.useRealTimers();
		vi.restoreAllMocks();
		platforms[0].fetch_mode = 'browser';
	});

	const daily = { schedule_interval_hours: 24, schedule_preferred_hour: 9 };
	const imported = async (task: Record<string, unknown>) => {
		await importTasks([task]);
		return inserted.at(-1);
	};

	it('has a first run, at its hour where the applicant is', async () => {
		expect(await imported(daily)).toMatchObject({
			...daily,
			next_scheduled_run: new Date('2026-12-21T08:00:00Z')
		});
		expect(localeFor).toHaveBeenCalledWith('user-1', 12);
		// Weekly too, as when the schedule is set on the task page.
		expect(
			await imported({ schedule_interval_hours: 168, schedule_preferred_hour: 12 })
		).toMatchObject({ next_scheduled_run: new Date('2026-12-20T11:00:00Z') });
	});

	it('starts some time after its hour, except for a feed', async () => {
		vi.spyOn(Math, 'random').mockReturnValue(0.5);
		expect(await imported(daily)).toMatchObject({
			next_scheduled_run: new Date('2026-12-21T08:22:30Z')
		});
		platforms[0].fetch_mode = 'feed';
		expect(await imported(daily)).toMatchObject({
			next_scheduled_run: new Date('2026-12-21T08:00:00Z')
		});
	});

	it('goes by UTC for an applicant whose time zone nobody knows', async () => {
		localeFor.mockResolvedValue({ timezone: null, languages: [] });
		expect(await imported(daily)).toMatchObject({
			next_scheduled_run: new Date('2026-12-21T09:00:00Z')
		});
	});

	it('is none for a task without one', async () => {
		expect(await imported({ schedule_interval_hours: null })).toMatchObject({
			schedule_interval_hours: null,
			next_scheduled_run: null
		});
		expect(localeFor).not.toHaveBeenCalled();
	});

	it.each([0, 1, -24, 36, '24', {}])('is none for an interval of %j', async (interval) => {
		expect(await imported({ ...daily, schedule_interval_hours: interval })).toMatchObject({
			schedule_interval_hours: null,
			next_scheduled_run: null
		});
	});

	it.each([24, -1, 8.5, null])('is at nine for an hour of %j', async (hour) => {
		expect(await imported({ ...daily, schedule_preferred_hour: hour })).toMatchObject({
			schedule_preferred_hour: 9,
			next_scheduled_run: new Date('2026-12-21T08:00:00Z')
		});
	});

	// Whoever imports it: the copy a demo starts with, or a file its visitor brings.
	it.each([{ is_demo: true }, { is_demo_template: true }])(
		'is kept but not started for an account with %j',
		async (account) => {
			demo = account;
			expect(await imported(daily)).toMatchObject({ ...daily, next_scheduled_run: null });
		}
	);
});
