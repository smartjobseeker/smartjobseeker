import { beforeEach, describe, expect, it, vi } from 'vitest';

const platform = vi.fn();
const device = vi.fn();
const createImportTask = vi.fn();
const skills = vi.fn();

vi.mock('#lib/server/db/index.ts', () => ({
	dbDirect: {
		select: () => ({ from: () => ({ innerJoin: () => ({ where: () => skills() }) }) }),
		query: {
			job_platforms: { findFirst: () => platform() }
		}
	}
}));
vi.mock('#lib/server/config.ts', () => ({ config: { defaultMaxJobs: null } }));
vi.mock('#lib/server/job/match-preferences.ts', () => ({
	readMatchPreferences: async () => ({ work_location: ['Remote'], remote_only: false, places: [] })
}));
vi.mock('#lib/server/sjs-browser-status.ts', () => ({ getPreferredDevice: () => device() }));
vi.mock('./create-task.ts', () => ({
	createImportTask: (...args: unknown[]) => createImportTask(...args)
}));
import { createQuickTask } from './quick-task.ts';

const who = { user: { id: 'user-1' }, profileId: 5 };
const made = (call = 0) => createImportTask.mock.calls[call][0];

beforeEach(() => {
	vi.clearAllMocks();
	platform.mockResolvedValue({ search_page_url: 'https://jobs.example/search', fetch_mode: null });
	device.mockResolvedValue({ apiKeyId: 9 });
	skills.mockResolvedValue([]);
	createImportTask.mockResolvedValue({ ok: true, taskId: 1 });
});

describe('a task from a site in the list', () => {
	it('searches with the keywords and the match settings, on the connected device', async () => {
		expect(await createQuickTask({ platformId: 7 }, 'Backend Developer', who)).toEqual({
			ok: true,
			taskId: 1
		});
		expect(made()).toMatchObject({
			site: { platformId: 7, isNew: false },
			searchTerm: 'Backend Developer',
			searchFilters: { work_location: ['remote'] },
			browserProvider: 'tunnel',
			deviceId: 9
		});
	});

	it('searches for everything without keywords', async () => {
		await createQuickTask({ platformId: 7 }, null, who);
		expect(made().searchTerm).toBeNull();
	});

	it('names no browser without a device, or for a feed', async () => {
		device.mockResolvedValue(null);
		await createQuickTask({ platformId: 7 }, 'Backend Developer', who);
		device.mockResolvedValue({ apiKeyId: 9 });
		platform.mockResolvedValue({ search_page_url: null, fetch_mode: 'feed' });
		await createQuickTask({ platformId: 7 }, 'Backend Developer', who);
		for (const call of [0, 1])
			expect(made(call)).toMatchObject({ browserProvider: null, deviceId: null });
	});
});

describe('a task from an address', () => {
	it('is refused when that is no address', async () => {
		expect(await createQuickTask({ address: 'acme' }, 'Backend Developer', who)).toMatchObject({
			ok: false,
			status: 400
		});
		expect(createImportTask).not.toHaveBeenCalled();
	});

	it('searches a site we do not know with one skill', async () => {
		skills.mockResolvedValue([{ name: 'Backend' }, { name: null }]);
		await createQuickTask({ address: 'https://acme.example/jobs' }, 'Backend Developer', who);
		expect(made().searchTerm).toBe('Backend');
	});

	it('leaves a search somebody pasted as it is', async () => {
		await createQuickTask({ address: 'https://acme.example/jobs?q=x' }, 'Backend Developer', who);
		expect(made()).toMatchObject({
			site: { platformId: null, isNew: true, url: 'https://acme.example' },
			searchUrl: 'https://acme.example/jobs?q=x',
			searchTerm: null,
			searchFilters: {}
		});
	});

	it('is only opened when the site takes no keywords there', async () => {
		createImportTask.mockResolvedValueOnce({ ok: false, status: 400, error: 'No keywords' });
		expect(
			await createQuickTask({ address: 'https://acme.example/jobs' }, 'Backend Developer', who)
		).toEqual({
			ok: true,
			taskId: 1
		});
		expect(made(0).searchTerm).toBe('Backend Developer');
		expect(made(1)).toMatchObject({ searchTerm: null, searchFilters: {} });
	});

	it('says why when it is refused either way', async () => {
		const refused = { ok: false, status: 403, error: 'Not in a demo' };
		createImportTask.mockResolvedValue(refused);
		expect(
			await createQuickTask({ address: 'https://acme.example/jobs' }, 'Backend Developer', who)
		).toEqual(refused);
	});
});
