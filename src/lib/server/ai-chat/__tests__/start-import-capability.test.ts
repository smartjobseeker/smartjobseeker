/**
 * Starting imports, over the write path an agent reaches it by and the approval
 * the applicant gives.
 *
 * What is worth pinning: nothing starts without an approval, on any key; what is
 * approved is what the card showed; one task that cannot start does not stop the
 * others; and an undo touches only the schedules this set.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';

const PROFILE = 12;
const state = vi.hoisted(() => ({
	rows: [] as Record<string, unknown>[],
	blockers: {} as Record<number, { key: string; detail: string }[]>,
	eligible: true,
	usage: 'About 20% of the plan.' as string | null,
	/** The connected device a task without one of its own would take. */
	connected: null as { id: number; name: string; sharedBy: string | null } | null,
	estimate: vi.fn(),
	start: vi.fn(),
	update: vi.fn(),
	file: vi.fn(),
	logged: vi.fn()
}));

vi.mock('#lib/server/import-tasks/task-to-edit.ts', () => ({
	importTaskUser: async () => ({ id: 'user-1', is_demo: false }),
	readTaskToEdit: async () => null,
	deleteDraftTask: vi.fn()
}));
vi.mock('#lib/server/import-tasks/read-tasks.ts', () => ({
	importTaskRows: async (profileId: number, id?: number) =>
		structuredClone(
			profileId === PROFILE ? state.rows.filter((row) => id === undefined || row.id === id) : []
		),
	withBlockers: async (rows: { id: number }[]) =>
		rows.map((row) => ({ ...row, blockers: state.blockers[row.id] ?? [] }))
}));
vi.mock('#lib/server/import-tasks/runs-on.ts', async (importOriginal) => ({
	...(await importOriginal<typeof import('#lib/server/import-tasks/runs-on.ts')>()),
	runsOn: async (id: number | null) =>
		id === null
			? { pinned: false, device: state.connected }
			: { pinned: true, device: { id, name: 'Home NAS', sharedBy: 'Alex Morgan' } }
}));
vi.mock('#lib/server/import-tasks/usage-estimate.ts', () => ({
	usageEstimate: async (...args: unknown[]) => {
		state.estimate(...args);
		return state.usage;
	}
}));
vi.mock('#lib/server/import-tasks/start-run.ts', () => ({ startImportRun: state.start }));
vi.mock('#lib/server/import-tasks/update-task.ts', () => ({ updateImportTask: state.update }));
vi.mock('#lib/server/import-tasks/create-task.ts', () => ({ createImportTask: vi.fn() }));
vi.mock('#lib/server/import-tasks/sites-offered.ts', () => ({ sitesOffered: async () => [] }));
vi.mock('#lib/server/account/spend-eligibility.ts', () => ({
	getSpendEligibility: async () => ({ allowed: state.eligible })
}));
vi.mock('#lib/server/ai-chat/edit-log.ts', () => ({ recordEdit: state.logged }));
vi.mock('#lib/server/mcp/burst.ts', () => ({ recentDirectWrites: async () => 0 }));
vi.mock('#lib/server/notifications.ts', () => ({ createNotification: async () => {} }));
vi.mock('#lib/server/mcp/requests.ts', async (importOriginal) => ({
	...(await importOriginal<typeof import('#lib/server/mcp/requests.ts')>()),
	createRequest: state.file,
	pendingRequestIds: async () => [9],
	countRequests: async () => 1
}));

import {
	CAPABILITIES,
	describeProposalChanges,
	executeCapability,
	writeRefusal
} from '../capabilities';
import { runWrite } from '#lib/server/mcp/call/write.ts';
import type { VerifiedMcpKey } from '#lib/server/mcp/keys.ts';
import { writeTool } from '#lib/server/mcp/tools.ts';

const MINE = { id: 8, name: 'Laptop', sharedBy: null };
const NAME = 'start_import_tasks';
const ACTOR = { profileId: PROFILE, isStaff: false };
const TARGET = { id: PROFILE, label: 'Import Tasks', path: '/jobs/import/tasks' };

const row = (id: number, over: Record<string, unknown> = {}, mode = 'browser') => ({
	id,
	profile_id: PROFILE,
	platform_id: 3,
	is_active: false,
	schedule_interval_hours: null,
	schedule_preferred_hour: 9,
	search_term: `search ${id}`,
	search_url: null,
	search_places: null,
	search_location: 'Ghent',
	search_remote_anywhere: false,
	search_filters: { work_location: ['remote'] },
	max_jobs: 25,
	skip_first: null,
	stop_after_duplicates: 5,
	skip_existing: true,
	note: null,
	sjsbrowser_api_key: null,
	job_platform: { name: 'Example Board', fetch_mode: mode },
	...over
});

const ask = async (
	args: Record<string, unknown>,
	scope: 'write' | 'propose' | 'read' = 'write',
	profileId = PROFILE
) => {
	const key = { profileId, userId: 'user-1', keyId: 1, name: 'Agent', scope } as VerifiedMcpKey;
	const result = await runWrite(NAME, { rationale: 'asked', ...args }, key);
	return { ...result, text: result.content[0].text };
};

/** File a request and hand back what was stored, as the jsonb column would. */
async function filed(args: Record<string, unknown>) {
	state.file.mockClear();
	const { text, isError } = await ask(args);
	expect(isError, text).toBeFalsy();
	const { fields, previous } = state.file.mock.calls[0][0];
	return JSON.parse(JSON.stringify({ fields, previous })) as {
		fields: Record<string, unknown>;
		previous: Record<string, unknown>;
	};
}

const approve = (request: Awaited<ReturnType<typeof filed>>, actor = ACTOR) =>
	executeCapability(NAME, TARGET, actor, request.fields, 'mcp', { expected: request.previous });

const RUN = { 'import.task_ids': [1, 2], 'import.run_now': true };
const DAILY = { ...RUN, 'import.every_days': 1, 'import.hour': 7 };

beforeEach(() => {
	vi.clearAllMocks();
	vi.spyOn(console, 'error').mockImplementation(() => {});
	state.rows = [row(1), row(2), row(3, {}, 'feed')];
	state.blockers = {};
	state.eligible = true;
	state.connected = MINE;
	state.usage = 'About 20% of the plan.';
	state.start.mockResolvedValue({ ok: true, status: 'queued', runId: 40, jobId: 'job' });
	state.update.mockResolvedValue({ ok: true });
	state.logged.mockResolvedValue(77);
	state.file.mockImplementation(async (opts) => ({
		id: 9,
		replaced: [],
		carried: [],
		overlapping: [],
		fields: opts.fields,
		previous: opts.previous
	}));
});

describe('asking', () => {
	it('is always a request, and starts nothing on any key', async () => {
		for (const scope of ['write', 'propose', 'read'] as const) {
			await ask(RUN, scope);
			await ask(DAILY, scope);
			await ask({ ...DAILY, is_active: true, approval: { stored: {} } }, scope);
		}
		expect(state.file).toHaveBeenCalledTimes(6);
		expect(state.start).not.toHaveBeenCalled();
		expect(state.update).not.toHaveBeenCalled();
	});

	it('is refused by the write itself when nobody approved it', async () => {
		expect(await executeCapability(NAME, TARGET, ACTOR, DAILY, 'mcp')).toMatchObject({
			ok: false,
			error: expect.stringContaining('Only the applicant')
		});
		expect(state.start).not.toHaveBeenCalled();
		expect(state.update).not.toHaveBeenCalled();
	});

	it('says so in its title, replaces one still waiting, and takes no address', () => {
		const tool = writeTool(NAME);
		expect(tool.annotations?.title).toContain('needs your approval');
		expect(CAPABILITIES[NAME].waitingRequests).toBe('replace');
		expect(Object.keys(tool.inputSchema.properties ?? {}).join(' ')).not.toMatch(/url|address/);
		expect(tool.inputSchema.additionalProperties).toBe(false);
	});

	it('gives the agent the link and the estimate', async () => {
		const { text } = await ask(RUN);
		expect(text).toContain('About 20% of the plan.');
		expect(text).toMatch(/ai-changes#request-9/);
	});

	it('estimates every run at the most it may bring in', async () => {
		state.rows = [row(1, { max_jobs: null }), row(2), row(3, { max_jobs: 10 }, 'feed')];
		await ask({ ...DAILY, 'import.task_ids': [1, 2, 3, 3], 'import.every_days': 7 });
		const schedule = { runNow: true, intervalHours: 168 };
		expect(state.estimate).toHaveBeenCalledExactlyOnceWith('user-1', [
			{ jobs: 100, isFeed: false, ...schedule },
			{ jobs: 25, isFeed: false, ...schedule },
			{ jobs: 10, isFeed: true, ...schedule }
		]);
	});

	it.each<[string, Record<string, unknown>, string]>([
		['no tasks', { 'import.task_ids': [], 'import.run_now': true }, 'at least one'],
		['a task that is not there', { ...RUN, 'import.task_ids': [1, 99] }, 'no import task 99'],
		['neither a run nor a schedule', { ...RUN, 'import.run_now': false }, 'starts nothing'],
		['no word on running now', { 'import.task_ids': [1] }, 'true or false'],
		['another interval', { ...RUN, 'import.every_days': 4 }, '1, 2, 3, 5, 7, 14'],
		['an hour without a schedule', { ...RUN, 'import.hour': 7 }, 'goes with'],
		['an hour there is not', { ...DAILY, 'import.hour': 24 }, '0 to 23'],
		[
			'more than a device does in a sitting',
			{ ...RUN, 'import.task_ids': Array.from({ length: 21 }, (_, i) => i + 1) },
			'at most 20'
		]
	])('refuses %s', async (_what, args, error) => {
		const { text, isError } = await ask(args);
		expect(isError).toBe(true);
		expect(text).toContain(error);
		expect(state.file).not.toHaveBeenCalled();
	});

	it('knows nothing of another account’s tasks', async () => {
		const { text, isError } = await ask(RUN, 'write', 13);
		expect(isError).toBe(true);
		expect(text).toContain('no import task 1 or 2');
	});

	it('does not ask for a task that would not start, and says what stops it', async () => {
		state.blockers = { 2: [{ key: 'device', detail: 'Connect a device.' }] };
		const { text, isError } = await ask(RUN);
		expect(isError).toBe(true);
		expect(text).toContain('Example Board: search 2 (task 2): Connect a device.');
		expect(text).not.toContain('(task 1)');

		// The browser only has to be there when the schedule comes round.
		expect((await ask({ ...DAILY, 'import.run_now': false })).isError).toBeFalsy();
		state.blockers = { 2: [{ key: 'paused', detail: 'Not searched any more.' }] };
		expect((await ask({ ...DAILY, 'import.run_now': false })).isError).toBe(true);
	});
});

describe('the card', () => {
	const card = async (args: Record<string, unknown>) => {
		const { fields, previous } = await filed(args);
		return describeProposalChanges(NAME, fields, previous).map((change) => ({
			label: change.label,
			facts: Object.fromEntries((change.facts ?? []).map((fact) => [fact.label, fact.value]))
		}));
	};

	it('shows what each task searches for and when it runs', async () => {
		expect(await card(DAILY)).toEqual([
			{
				label: 'Example Board: search 1',
				facts: {
					Keywords: 'search 1',
					Where: 'Ghent',
					'Work location': 'Remote',
					'Most jobs per run': '25',
					'Runs on':
						'Whichever device is connected when it runs, your own first. Now that is Laptop',
					Runs: 'Once now, and every day around 7:00 AM'
				}
			},
			expect.objectContaining({ label: 'Example Board: search 2' })
		]);
	});

	it('names the device a task is set to and who shared it, and none for a feed', async () => {
		state.rows = [row(1, { sjsbrowser_api_key: 9 }), row(2), row(3, {}, 'feed')];
		state.connected = null;
		const cards = await card({ ...RUN, 'import.task_ids': [1, 2, 3] });
		expect(cards.map(({ facts }) => facts['Runs on'])).toEqual([
			'Home NAS, shared by Alex Morgan',
			'Whichever device is connected when it runs, your own first',
			undefined
		]);
	});

	it('says what schedule goes, or that the one there stays', async () => {
		state.rows = [row(1, { is_active: true, schedule_interval_hours: 168 }), row(2)];
		const runs = async (args: Record<string, unknown>) =>
			(await card(args)).map((change) => change.facts.Runs);
		expect(await runs(DAILY)).toEqual([
			'Once now, and every day around 7:00 AM (it was every week around 9:00 AM)',
			'Once now, and every day around 7:00 AM'
		]);
		expect(await runs(RUN)).toEqual([
			'Once now, then every week around 9:00 AM, as it does already',
			'Once now'
		]);
	});

	it('says a search has no keywords, and does not show an address the applicant gave', async () => {
		state.rows = [
			row(1, { search_term: null }),
			row(2, { search_url: 'https://jobs.example.com/?session=abc' })
		];
		const [open, own] = await card(RUN);
		expect(open.facts.Keywords).toContain('any job the site lists');
		expect(own.facts.Searches).toContain('the address set on its page');
		expect(JSON.stringify(state.file.mock.calls[0][0].previous)).not.toContain('session=abc');
	});

	it('says what an undo cannot do, before the click', async () => {
		const note = async (args: Record<string, unknown>) =>
			CAPABILITIES[NAME].approvalNote!((await filed(args)).previous);
		expect(await note(RUN)).toBe(
			'About 20% of the plan. An import that has started cannot be undone.'
		);
		expect(await note(DAILY)).toContain('puts the schedules back');
	});
});

describe('approving', () => {
	it('starts each in turn, puts it on its schedule, and reports', async () => {
		const request = await filed(DAILY);
		state.start
			.mockResolvedValueOnce({ ok: true, status: 'queued', runId: 1, jobId: 'a' })
			.mockResolvedValueOnce({
				ok: true,
				status: 'queued',
				runId: 2,
				jobId: 'b',
				startAt: new Date(Date.now() + 170_000)
			});
		expect(await approve(request)).toMatchObject({ ok: true });
		expect(state.start.mock.calls.map(([id, , options]) => [id, options])).toEqual([
			[1, { mayWait: true, onlyIf: expect.any(Function) }],
			[2, { mayWait: true, onlyIf: expect.any(Function) }]
		]);
		expect(state.update).toHaveBeenCalledTimes(2);
		expect(state.update.mock.calls[0].slice(0, 2)).toEqual([
			1,
			{ is_active: true, schedule_interval_hours: 24, schedule_preferred_hour: 7 }
		]);
		expect(state.logged.mock.calls[0][0].target).toEqual({
			...TARGET,
			report:
				'Example Board: search 1: started, and runs every day around 7:00 AM.\n' +
				'Example Board: search 2: starts in about 3 minutes, after the ones before it, ' +
				'and runs every day around 7:00 AM.'
		});
	});

	it('leaves the schedule and the pause alone for a run on its own', async () => {
		expect(await approve(await filed(RUN))).toMatchObject({ ok: true });
		expect(state.start).toHaveBeenCalledTimes(2);
		expect(state.update).not.toHaveBeenCalled();
	});

	it('starts the others when one cannot, and says which and why', async () => {
		const request = await filed({ ...DAILY, 'import.task_ids': [1, 2, 3] });
		state.start
			.mockResolvedValueOnce({ ok: false, status: 429, error: 'This demo is limited to 3 runs.' })
			.mockRejectedValueOnce(new Error('redis is gone'));
		expect(await approve(request)).toMatchObject({ ok: true });
		expect(state.update.mock.calls.map(([id]) => id)).toEqual([3]);
		const { report } = state.logged.mock.calls[0][0].target;
		expect(report).toContain('search 1: not started. This demo is limited to 3 runs.');
		expect(report).toContain('search 2: not started. Something went wrong on our side.');
		expect(report).toContain('search 3: started, and runs every day at 7:00 AM.');
		expect(report).not.toContain('redis');
	});

	it('is not applied when none can start, so it can be tried again', async () => {
		const request = await filed(DAILY);
		state.start.mockResolvedValue({ ok: false, status: 403, error: 'The plan is used up' });
		expect(await approve(request)).toMatchObject({
			ok: false,
			error: expect.stringContaining('search 2: not started. The plan is used up.')
		});
		expect(state.update).not.toHaveBeenCalled();
		expect(state.logged).not.toHaveBeenCalled();
	});

	it('is refused for an account that may not spend', async () => {
		const request = await filed(RUN);
		state.eligible = false;
		expect(await approve(request)).toMatchObject({ ok: false });
		expect(state.start).not.toHaveBeenCalled();
	});

	it('has staff rights only when the person approving has them', async () => {
		const request = await filed(RUN);
		await approve(request);
		expect(state.start.mock.calls[0][1]).toMatchObject({ id: 'user-1', is_staff: false });
		await approve(request, { ...ACTOR, isStaff: true });
		expect(state.start.mock.calls[2][1]).toMatchObject({ is_staff: true });
	});
});

describe('a task changed after it was asked for', () => {
	it.each<[string, Record<string, unknown>]>([
		['other keywords', { search_term: 'anything' }],
		['another place', { search_location: 'Haarlem' }],
		['fewer filters', { search_filters: {} }],
		['more jobs', { max_jobs: 100 }],
		['another device', { sjsbrowser_api_key: 9 }],
		['another address', { search_url: 'https://other.example.com' }],
		['a schedule of its own', { is_active: true, schedule_interval_hours: 24 }]
	])('voids the request: %s', async (_what, change) => {
		const request = await filed(RUN);
		state.rows[1] = row(2, change);
		const refusal = await writeRefusal(NAME, TARGET, ACTOR, request.fields, request.previous);
		expect(refusal?.error).toContain('"Example Board: search 2" changed after this was asked');
		expect(await approve(request)).toMatchObject({ ok: false });
		expect(state.start).not.toHaveBeenCalled();
	});

	it('is not started when it changes while the ones before it start', async () => {
		const request = await filed(RUN);
		// As the start asks it, of the row it has locked.
		state.start.mockImplementation(async (id, _user, { onlyIf }) => {
			const error = onlyIf(state.rows[id - 1]);
			state.rows[1] = row(2, { search_term: 'anything' });
			return error ? { ok: false, status: 409, error } : { ok: true, status: 'queued', runId: id };
		});
		expect(await approve(request)).toMatchObject({ ok: true });
		expect(state.logged.mock.calls[0][0].target.report).toBe(
			'Example Board: search 1: started.\n' +
				'Example Board: search 2: not started. It was changed just now.'
		);
	});

	it('is put on no schedule when it changed since either', async () => {
		await approve(await filed({ ...DAILY, 'import.run_now': false }));
		const { onlyIf } = state.update.mock.calls[0][2];
		expect(onlyIf(row(1))).toBeNull();
		expect(onlyIf(row(1, { search_term: 'anything' }))).toContain('changed');
		expect(onlyIf(row(1, { is_active: true }))).toContain('changed');
	});

	it('does not start on a shared device the card did not name', async () => {
		const request = await filed(RUN);
		state.connected = { id: 9, name: 'Home NAS', sharedBy: 'Alex Morgan' };
		expect(await approve(request)).toMatchObject({
			ok: false,
			error: expect.stringContaining('would now run on Home NAS, shared by Alex Morgan')
		});
		expect(state.start).not.toHaveBeenCalled();

		// One it did name, and one of their own, are fine.
		const named = await filed(RUN);
		expect(await approve(named)).toMatchObject({ ok: true });
		state.connected = { id: 10, name: 'Desktop', sharedBy: null };
		expect(await approve(named)).toMatchObject({ ok: true });
	});

	it('has to be asked again when the request is from before cards named a device', async () => {
		const request = await filed(RUN);
		for (const task of request.previous.tasks as Record<string, unknown>[]) delete task.device;
		expect(await approve(request)).toMatchObject({
			ok: false,
			error: expect.stringContaining('ask again')
		});
		expect(state.start).not.toHaveBeenCalled();
	});

	it('stands while nothing changed, without asking after devices again', async () => {
		const request = await filed(RUN);
		state.estimate.mockClear();
		state.blockers = { 1: [{ key: 'device', detail: 'x' }] };
		expect(await writeRefusal(NAME, TARGET, ACTOR, request.fields, request.previous)).toBeNull();
		expect(state.estimate).not.toHaveBeenCalled();
	});
});

describe('undoing', () => {
	const AFTER = { is_active: true, schedule_interval_hours: 24, schedule_preferred_hour: 7 };
	const undo = (previous: Record<string, unknown>) =>
		CAPABILITIES[NAME].revert!(TARGET, previous, ACTOR);

	it('puts back only the schedules that are still the ones this set', async () => {
		const { previous } = await filed({ ...DAILY, 'import.task_ids': [1, 2, 3] });
		// 2 was changed by hand since, and 3 never started.
		state.rows = [row(1, AFTER), row(2, { ...AFTER, schedule_interval_hours: 168 }), row(3)];
		await undo(previous);
		expect(state.update).toHaveBeenCalledExactlyOnceWith(
			1,
			{ is_active: false, schedule_interval_hours: null, schedule_preferred_hour: 9 },
			expect.anything()
		);
	});

	it('says so when there is nothing left to put back', async () => {
		const { previous } = await filed(DAILY);
		await expect(undo(previous)).rejects.toThrow('changed since');
	});

	it('is not offered for a run on its own', async () => {
		const can = async (args: Record<string, unknown>) =>
			CAPABILITIES[NAME].canRevert!((await filed(args)).previous);
		expect(await can(RUN)).toBe(false);
		expect(await can(DAILY)).toBe(true);
	});
});
