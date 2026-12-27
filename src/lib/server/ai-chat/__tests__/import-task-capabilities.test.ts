/**
 * The import task verbs over the write path an agent reaches them by.
 *
 * What is worth pinning: no direct write, on any key, starts a task or puts one
 * on a schedule; which changes wait; that no field carries a web address; and
 * that an undo puts back what was there.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { NewImportTask } from '#lib/server/import-tasks/create-task.ts';
import type { ImportTaskChanges } from '#lib/server/import-tasks/update-task.ts';

const place = (id: number, label: string, countries: string[]) => ({
	id,
	kind: 'city' as const,
	name: label.split(',')[0],
	label,
	country: countries[0],
	countries,
	lat: null,
	lon: null
});
const HAARLEM = place(1, 'Haarlem, North Holland, Netherlands', ['NL']);
const GHENT = place(2, 'Ghent, East Flanders, Belgium', ['BE']);

const BOARD = {
	id: 3,
	name: 'Example Board',
	status: 'published',
	fetch_mode: 'browser',
	search_page_url: 'https://jobs.example.com/search',
	login_page_url: 'https://jobs.example.com/login'
};
const FEED = {
	...BOARD,
	id: 4,
	name: 'Example Feed',
	fetch_mode: 'feed',
	search_page_url: null,
	login_page_url: null
};
const LISTING = { ...BOARD, id: 5, name: 'Example Listing', search_page_url: null };
const CLOSED = { ...BOARD, id: 6, name: 'Example Closed', status: 'paused' };

const PROFILE = 12;
const SHARED = { id: 9, name: 'Home NAS', sharedBy: 'Alex Morgan' };
const state = vi.hoisted(() => ({
	task: null as Record<string, unknown> | null,
	user: { id: 'user-1', is_demo: false },
	device: null as { id: number; name: string; sharedBy: string | null } | null,
	/** The devices this account may use. */
	usable: [9],
	create: vi.fn(),
	update: vi.fn(),
	remove: vi.fn(),
	stillDraft: vi.fn(),
	file: vi.fn()
}));

vi.mock('#lib/server/import-tasks/task-to-edit.ts', () => ({
	importTaskUser: async () => state.user,
	readTaskToEdit: async (profileId: number, id: number) =>
		profileId === PROFILE && state.task?.id === id ? state.task : null,
	deleteDraftTask: state.remove,
	stillDraft: state.stillDraft
}));
vi.mock('#lib/server/import-tasks/sites-offered.ts', () => ({
	sitesOffered: async () => [BOARD, FEED, LISTING, CLOSED]
}));
vi.mock('#lib/server/import-tasks/create-task.ts', () => ({ createImportTask: state.create }));
vi.mock('#lib/server/import-tasks/update-task.ts', () => ({ updateImportTask: state.update }));
vi.mock('#lib/server/import-tasks/runs-on.ts', async (importOriginal) => ({
	...(await importOriginal<typeof import('#lib/server/import-tasks/runs-on.ts')>()),
	runsOn: async (id: number | null) =>
		id !== null && state.usable.includes(id)
			? { pinned: true, device: { ...state.device, id } }
			: { pinned: false, device: state.device }
}));
vi.mock('#lib/server/places.ts', () => ({
	resolvePlaceText: async (name: string) => ({
		place: [HAARLEM, GHENT].find((p) => p.name === name.split(',')[0]) ?? null,
		candidates: name === 'Haarl' ? [HAARLEM] : []
	})
}));
vi.mock('#lib/server/ai-chat/edit-log.ts', () => ({ recordEdit: async () => 77 }));
vi.mock('#lib/server/mcp/burst.ts', () => ({ recentDirectWrites: async () => 1 }));
vi.mock('#lib/server/notifications.ts', () => ({ createNotification: async () => {} }));
vi.mock('#lib/server/mcp/requests.ts', async (importOriginal) => ({
	...(await importOriginal<typeof import('#lib/server/mcp/requests.ts')>()),
	createRequest: state.file,
	pendingRequestIds: async () => [9],
	countRequests: async () => 1
}));

import { CAPABILITIES, describeProposalChanges, executeCapability } from '../capabilities';
import {
	IMPORT_TASK_CAPABILITY_NAMES,
	type ImportTaskCapability
} from '../import-task-capabilities';
import { runWrite } from '#lib/server/mcp/call/write.ts';
import type { VerifiedMcpKey } from '#lib/server/mcp/keys.ts';
import { writeTool } from '#lib/server/mcp/tools.ts';

const ACTOR = { profileId: PROFILE, isStaff: false };

const write = async (
	name: ImportTaskCapability,
	args: Record<string, unknown>,
	scope: 'write' | 'propose' | 'read' = 'write',
	profileId = PROFILE
) => {
	const key = { profileId, userId: 'user-1', keyId: 1, name: 'Agent', scope };
	const result = await runWrite(name, { rationale: 'asked', ...args }, key as VerifiedMcpKey);
	return { ...result, text: result.content[0].text };
};

const task = (over: Record<string, unknown> = {}, site: Record<string, unknown> = BOARD) => {
	state.task = {
		id: 7,
		is_active: false,
		schedule_interval_hours: null,
		draft: true,
		search_term: 'react developer',
		search_url: null,
		search_places: [HAARLEM],
		search_location: null,
		search_remote_anywhere: false,
		search_filters: { work_location: ['remote'], sort_by: 'newest' },
		max_jobs: 25,
		note: null,
		job_platform: site,
		...over
	};
};
const running = (over: Record<string, unknown> = {}) =>
	task({ is_active: true, schedule_interval_hours: 24, draft: false, ...over });

const made = () => state.create.mock.calls[0][0] as NewImportTask;
const changed = () => state.update.mock.calls[0][1] as ImportTaskChanges;

beforeEach(() => {
	vi.clearAllMocks();
	state.user = { id: 'user-1', is_demo: false };
	state.device = null;
	state.usable = [9];
	state.create.mockResolvedValue({ ok: true, taskId: 501 });
	state.update.mockResolvedValue({ ok: true });
	state.remove.mockResolvedValue(true);
	state.file.mockImplementation(async (opts) => ({
		id: 9,
		replaced: [],
		carried: [],
		overlapping: [],
		fields: opts.fields,
		previous: opts.previous
	}));
	task();
});

describe('add_import_task', () => {
	it('makes a task that is paused and on no schedule, on the device that is connected', async () => {
		state.device = SHARED;
		const { text, isError } = await write('add_import_task', {
			'import.platform_id': 3,
			'import.keywords': ' react developer ',
			'import.places': ['Haarlem, Netherlands'],
			'import.work_location': ['remote', 'hybrid'],
			'import.time_posted': 'week',
			'import.sort_by': 'relevance'
		});

		expect(isError).toBeFalsy();
		expect(made()).toMatchObject({
			site: { platformId: 3, isNew: false, url: null, loginPageUrl: null },
			searchUrl: null,
			searchTerm: 'react developer',
			searchPlaces: [HAARLEM],
			searchLocation: null,
			searchFilters: { work_location: ['remote', 'hybrid'], time_posted: 'week' },
			isActive: false,
			scheduleIntervalHours: null,
			loginMode: 'manual',
			browserProvider: 'tunnel',
			deviceId: 9
		});
		expect(text).toMatch(/https?:\/\/\S+\/jobs\/import\/tasks\/501/);
		expect(text).toContain('paused and has no schedule');
	});

	it('gives a feed several places, and no device', async () => {
		state.device = SHARED;
		await write('add_import_task', {
			'import.platform_id': 4,
			'import.places': ['Haarlem', 'Ghent'],
			'import.remote_anywhere': true
		});
		expect(made()).toMatchObject({
			searchPlaces: [HAARLEM, GHENT],
			searchRemoteAnywhere: true,
			deviceId: null,
			browserProvider: null,
			loginMode: 'none'
		});
	});

	it('types a place nobody knows into a site’s own box, and never sends a feed out without it', async () => {
		await write('add_import_task', { 'import.platform_id': 3, 'import.places': ['Bay Area'] });
		expect(made()).toMatchObject({ searchPlaces: null, searchLocation: 'Bay Area' });

		state.create.mockClear();
		const feed = { 'import.platform_id': 4, 'import.places': ['Haarl'] };
		// The same answer whether it would write or ask.
		for (const scope of ['write', 'propose'] as const) {
			const { isError, text } = await write('add_import_task', feed, scope);
			expect(isError).toBe(true);
			expect(text).toContain(`Did you mean "${HAARLEM.label}"?`);
		}
		expect(state.create).not.toHaveBeenCalled();
		expect(state.file).not.toHaveBeenCalled();
	});

	it.each<[string, Record<string, unknown>, string]>([
		['a site that is not offered', { 'import.platform_id': 99 }, 'no job site 99'],
		['a paused site', { 'import.platform_id': 6 }, 'is paused'],
		[
			'keywords where there is no search',
			{ 'import.platform_id': 5, 'import.keywords': 'react' },
			'has no search to fill in'
		],
		[
			'a place longer than a name',
			{ 'import.platform_id': 4, 'import.places': ['x'.repeat(201)] },
			'200 characters'
		],
		[
			'two places in one location box',
			{ 'import.platform_id': 3, 'import.places': ['Haarlem', 'Ghent'] },
			'takes one place'
		],
		[
			'remote as a place',
			{ 'import.platform_id': 4, 'import.places': ['Remote'] },
			'is not a place'
		],
		[
			'a filter value that is none',
			{ 'import.platform_id': 3, 'import.work_location': ['home'] },
			'Use: any, remote, hybrid, onsite'
		],
		['too many jobs', { 'import.platform_id': 3, 'import.max_jobs': 5000 }, 'from 1 to 100']
	])('refuses %s', async (_what, args, said) => {
		const { isError, text } = await write('add_import_task', args);
		expect(isError).toBe(true);
		expect(text).toContain(said);
		expect(state.create).not.toHaveBeenCalled();
	});

	it('is a request on a key that only proposes, with a card in words', async () => {
		await write(
			'add_import_task',
			{
				'import.platform_id': 3,
				'import.places': ['Haarlem'],
				'import.work_location': ['onsite']
			},
			'propose'
		);
		expect(state.create).not.toHaveBeenCalled();
		const { fields, previous } = state.file.mock.calls[0][0];
		expect(
			describeProposalChanges('add_import_task', fields, previous).map(({ label, to }) => [
				label,
				to
			])
		).toEqual([
			['Job site', 'Example Board'],
			['Where', HAARLEM.label],
			['Work location', 'On-site'],
			['Runs on', 'Whichever device is connected when it runs, your own first']
		]);
	});

	describe('the device of a task that waits for them', () => {
		const asked = async (site: number) => {
			await write('add_import_task', { 'import.platform_id': site }, 'propose');
			const { fields, previous } = state.file.mock.calls[0][0];
			return JSON.parse(JSON.stringify({ fields, previous }));
		};
		const runsOnCard = ({ fields, previous }: Awaited<ReturnType<typeof asked>>) =>
			describeProposalChanges('add_import_task', fields, previous).find(
				({ label }) => label === 'Runs on'
			)?.to;
		const approve = ({ fields, previous }: Awaited<ReturnType<typeof asked>>) =>
			executeCapability('add_import_task', { id: PROFILE, label: 'x' }, ACTOR, fields, 'mcp', {
				expected: previous
			});

		it('is on the card with who shared it, and is the one it gets', async () => {
			state.device = SHARED;
			const request = await asked(3);
			expect(runsOnCard(request)).toBe('Home NAS, shared by Alex Morgan');

			// Another one is connected by the time they approve.
			state.device = { id: 10, name: 'Desktop', sharedBy: null };
			expect(await approve(request)).toMatchObject({ ok: true });
			expect(made()).toMatchObject({ deviceId: 9, browserProvider: 'tunnel' });
		});

		it('is none when the card named none, or one that is no longer theirs to use', async () => {
			const none = await asked(3);
			state.device = SHARED;
			await approve(none);
			expect(made().deviceId).toBeNull();

			state.file.mockClear();
			state.create.mockClear();
			const shared = await asked(3);
			state.usable = [];
			await approve(shared);
			expect(made().deviceId).toBeNull();
		});

		it('is none for a request from before cards named one', async () => {
			state.device = SHARED;
			const request = await asked(3);
			delete request.previous.device;
			expect(runsOnCard(request)).toBeUndefined();
			await approve(request);
			expect(made().deviceId).toBeNull();
		});

		it('is not on the card of a feed', async () => {
			state.device = SHARED;
			expect(runsOnCard(await asked(4))).toBeUndefined();
		});
	});

	it('is undone by deleting the task, until it has been started', async () => {
		const target = { id: 501, label: 'x' };
		await CAPABILITIES.add_import_task.revert!(target, {}, ACTOR);
		expect(state.remove).toHaveBeenCalledWith(PROFILE, 501);

		state.remove.mockResolvedValue(false);
		await expect(CAPABILITIES.add_import_task.revert!(target, {}, ACTOR)).rejects.toThrow(
			'started since'
		);
	});
});

describe('edit_import_task', () => {
	it('changes a draft at once, and leaves the filters it was not sent', async () => {
		const { isError } = await write('edit_import_task', {
			task_id: 7,
			'import.keywords': 'svelte developer',
			'import.work_location': ['hybrid']
		});
		expect(isError).toBeFalsy();
		expect(changed()).toEqual({
			search_term: 'svelte developer',
			search_filters: { sort_by: 'newest', work_location: ['hybrid'] }
		});
	});

	it.each([
		['on a schedule', { is_active: true, schedule_interval_hours: 24 }],
		['paused, and run before', {}]
	])('asks before it changes one that is %s', async (_what, over) => {
		task({ ...over, draft: false });
		// An empty field too: filling one narrows or widens a search all the same.
		await write('edit_import_task', { task_id: 7, 'import.note': 'Mornings' });
		expect(state.update).not.toHaveBeenCalled();
		expect(state.file).toHaveBeenCalledOnce();
	});

	it('pauses at once, but not along with another change', async () => {
		running();
		await write('edit_import_task', { task_id: 7, 'import.paused': true });
		expect(changed()).toEqual({ is_active: false });

		state.update.mockClear();
		await write('edit_import_task', {
			task_id: 7,
			'import.paused': true,
			'import.keywords': 'svelte'
		});
		expect(state.update).not.toHaveBeenCalled();
		expect(state.file).toHaveBeenCalledOnce();
	});

	it('does not resume one', async () => {
		task({ draft: false });
		const { isError, text } = await write('edit_import_task', {
			task_id: 7,
			'import.paused': false
		});
		expect(isError).toBe(true);
		expect(text).toContain('start_import_tasks');
		expect(state.update).not.toHaveBeenCalled();
	});

	it('writes only while it is a draft, unless they approved it or it only pauses', async () => {
		const run = (fields: Record<string, unknown>, options = {}) =>
			executeCapability('edit_import_task', { id: 7, label: 'x' }, ACTOR, fields, 'mcp', options);
		const condition = () => state.update.mock.lastCall?.[2].onlyIf;
		const fields = { 'import.keywords': 'svelte' };

		await run(fields);
		expect(condition()).toBe(state.stillDraft);
		await run({ 'import.paused': true });
		expect(condition()).toBeUndefined();
		await run(fields, { expected: { 'import.keywords': 'react developer' } });
		expect(condition()).toBeUndefined();

		state.update.mockResolvedValue({ ok: false, status: 409, error: 'started since' });
		expect(await run(fields)).toMatchObject({ ok: false, reason: 'invalid' });
	});

	it('refuses an approval when the search has changed since it was asked for', async () => {
		running({ search_term: 'changed by hand' });
		const outcome = await executeCapability(
			'edit_import_task',
			{ id: 7, label: 'x' },
			ACTOR,
			{ 'import.keywords': 'svelte' },
			'mcp',
			{ expected: { 'import.keywords': 'react developer' } }
		);
		expect(outcome).toMatchObject({ ok: false, reason: 'stale' });
	});

	it('reads another profile’s task as not there', async () => {
		const { isError, text } = await write(
			'edit_import_task',
			{ task_id: 7, 'import.paused': true },
			'write',
			13
		);
		expect(isError).toBe(true);
		expect(text).toContain('no import task 7');
	});

	it('says keywords do nothing on a task with an address of its own', async () => {
		task({ search_url: 'https://jobs.example.com/mine' });
		const { isError, text } = await write('edit_import_task', {
			task_id: 7,
			'import.keywords': 'svelte'
		});
		expect(isError).toBe(true);
		expect(text).toContain('address the applicant gave');
		expect(text).not.toContain('https://jobs.example.com/mine');
	});

	it('keeps a feed’s remote flag when the text that held it is replaced', async () => {
		task({ search_places: null, search_location: 'Germany, remote' }, FEED);
		await write('edit_import_task', { task_id: 7, 'import.places': ['Ghent'] });
		expect(changed()).toEqual({
			search_places: [GHENT],
			search_location: null,
			search_remote_anywhere: true
		});
	});

	it('puts back the very places and the values it replaced', async () => {
		const outcome = await executeCapability(
			'edit_import_task',
			{ id: 7, label: 'x' },
			ACTOR,
			{ 'import.places': ['Ghent'], 'import.sort_by': null, 'import.keywords': 'svelte' },
			'mcp'
		);
		if (!outcome.ok) throw new Error(outcome.error);
		task({ search_term: 'svelte', search_places: [GHENT], search_filters: {} });
		state.update.mockClear();
		await CAPABILITIES.edit_import_task.revert!({ id: 7, label: 'x' }, outcome.previous, ACTOR);
		expect(changed()).toEqual({
			search_term: 'react developer',
			search_filters: { sort_by: 'newest' },
			search_places: [HAARLEM],
			search_location: null,
			search_remote_anywhere: false
		});
	});

	it('resumes a task when the applicant undoes a pause', async () => {
		await CAPABILITIES.edit_import_task.revert!(
			{ id: 7, label: 'x' },
			{ 'import.paused': false },
			ACTOR
		);
		expect(changed()).toEqual({ is_active: true });
	});
});

describe('what neither tool can do', () => {
	it('has no field for an address, a schedule or a start', () => {
		// The third asks for a start, and is held to that in start-import-capability.test.ts.
		expect(IMPORT_TASK_CAPABILITY_NAMES).toEqual([
			'add_import_task',
			'edit_import_task',
			'start_import_tasks'
		]);
		for (const name of ['add_import_task', 'edit_import_task'] as const) {
			const { properties, additionalProperties } = writeTool(name).inputSchema;
			expect(additionalProperties).toBe(false);
			expect(Object.values(CAPABILITIES[name].fields)).not.toContain('url');
			expect(Object.keys(properties ?? {}).join(' ')).not.toMatch(
				/url|address|schedule|start|active/
			);
		}
	});

	// updateImportTask lets a demo send back the address its task already has, so
	// this end has to send none at all, and to say that it is a demo.
	it.each([true, false])('sends no address, a demo account or not (%s)', async (is_demo) => {
		state.user = { id: 'user-1', is_demo };
		const address = 'https://mail.example.com/';
		const sneaked = { search_url: address, platform_url: address, 'import.search_url': address };

		await write('add_import_task', { 'import.platform_id': 3, ...sneaked });
		expect(JSON.stringify(made())).not.toContain('example.com');
		expect(state.create.mock.calls[0][1].user).toEqual({ id: 'user-1', is_demo });

		await write('edit_import_task', { task_id: 7, 'import.note': 'x', ...sneaked });
		expect(changed()).toEqual({ note: 'x' });
		expect(state.update.mock.calls[0][2]).toMatchObject({
			user: { id: 'user-1', is_demo },
			isStaff: false
		});
	});

	it('never starts or schedules a task by any direct write', async () => {
		const values: Record<string, unknown> = {
			'import.platform_id': 4,
			'import.keywords': 'x',
			'import.places': ['Ghent'],
			'import.remote_anywhere': true,
			'import.note': 'x',
			'import.max_jobs': 5,
			'import.sort_by': 'newest',
			'import.paused': true
		};
		for (const scope of ['write', 'propose', 'read'] as const) {
			for (const sneaked of [{}, { is_active: true, schedule_interval_hours: 1 }]) {
				task({}, FEED);
				await write('add_import_task', { ...values, ...sneaked }, scope);
				await write('edit_import_task', { task_id: 7, ...values, ...sneaked }, scope);
				running();
				await write('edit_import_task', { task_id: 7, 'import.paused': true, ...sneaked }, scope);
			}
		}
		expect(state.create).toHaveBeenCalledTimes(2);
		for (const [input] of state.create.mock.calls) {
			expect(input).toMatchObject({ isActive: false, scheduleIntervalHours: null });
		}
		expect(state.update).toHaveBeenCalledTimes(4);
		for (const [, body] of state.update.mock.calls) {
			expect(body.is_active).not.toBe(true);
			expect(Object.keys(body).join(' ')).not.toContain('schedule');
		}
	});
});
