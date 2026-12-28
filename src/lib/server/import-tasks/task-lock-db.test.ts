/**
 * An agent's edit of a draft and the start of the same task, meeting, against a
 * real database: a scratch one built from the migrations. Whichever comes first,
 * no run may search for something the applicant did not see. It is the locks that
 * decide, so none of it shows without a database.
 *
 * And runs asked for at the same moment, of one task or on one device, which are
 * counted under a lock for the same reason.
 *
 * Needs a Postgres server it may create a database on, read from
 * SJS_POSTGRES_URL_HOST, like `demo/__tests__/run-cap-db.test.ts`:
 *
 *   SJS_POSTGRES_URL_HOST=postgres://postgres:postgres@localhost:5432/smartjobseeker \
 *     npx vitest run src/lib/server/import-tasks/task-lock-db.test.ts
 *
 * Skipped without one.
 */
import { drizzle } from 'drizzle-orm/node-postgres';
import { migrate } from 'drizzle-orm/node-postgres/migrator';
import { resolve } from 'node:path';
import pg from 'pg';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { describeDb, openScratch, urlFor } from '#lib/test-utils/scratch-db.ts';
import type { TaskCondition } from './task-lock.ts';

// oss's test setup mocks the database and the environment for every test;
// this one runs against a real database, so it takes both back.
vi.unmock('#lib/server/db/index.ts');
vi.unmock('#lib/tools/get-env.ts');
const addScrapeJob = vi.hoisted(() => vi.fn());
vi.mock('#lib/server/queue/scraper-queue.ts', () => ({
	addScrapeJob,
	getActiveJobForSearch: async () => undefined,
	getWaitingJobForSearch: async () => undefined,
	removeWaitingJob: async () => true
}));

const SCRATCH = 'sjs_test_import_task_lock';

const PROFILE = 101;
const TASK = 7;
const USER = { id: 'owner' };

describeDb('starting import tasks', () => {
	let admin: pg.Client;
	let client: pg.Client;
	let tasks: typeof import('./task-to-edit.ts');
	let updateImportTask: typeof import('./update-task.ts').updateImportTask;
	let startImportRun: typeof import('./start-run.ts').startImportRun;
	let queueImportRun: typeof import('./queue-run.ts').queueImportRun;
	let capabilities: typeof import('#lib/server/ai-chat/capabilities.ts').CAPABILITIES;

	beforeAll(async () => {
		admin = await openScratch(SCRATCH);
		client = new pg.Client({ connectionString: urlFor(SCRATCH) });
		await client.connect();
		await migrate(drizzle(client), {
			migrationsFolder: resolve(import.meta.dirname, '../../../../drizzle')
		});
		await client.query(
			`INSERT INTO users (id, email, is_approved) VALUES ('owner', 'owner@example.com', true)`
		);
		await client.query(
			`INSERT INTO profiles (id, user_id, title) VALUES (${PROFILE}, 'owner', 'Backend Developer')`
		);
		await client.query(
			`INSERT INTO job_platforms (id, key, name, url, status, fetch_mode)
			 VALUES (900, 'example_feed', 'Example Feed', 'https://jobs.example.com', 'published', 'feed')`
		);

		// The app's db module reads these when it is first imported.
		process.env.SJS_POSTGRES_URL_HOST = urlFor(SCRATCH);
		process.env.SJS_POSTGRES_URL_DOCKER = urlFor(SCRATCH);
		process.env.SJS_DATABASE_URL = urlFor(SCRATCH);
		tasks = await import('./task-to-edit.ts');
		updateImportTask = (await import('./update-task.ts')).updateImportTask;
		startImportRun = (await import('./start-run.ts')).startImportRun;
		queueImportRun = (await import('./queue-run.ts')).queueImportRun;
		capabilities = (await import('#lib/server/ai-chat/capabilities.ts')).CAPABILITIES;
	}, 120_000);

	afterAll(async () => {
		await client?.end();
		await admin?.query(`DROP DATABASE IF EXISTS ${SCRATCH} WITH (FORCE)`);
		await admin?.end();
	});

	beforeEach(async () => {
		vi.spyOn(console, 'log').mockImplementation(() => {});
		addScrapeJob.mockReset().mockResolvedValue({ id: 'job' });
		await client.query('DELETE FROM search_tasks');
		await client.query('DELETE FROM capability_edits');
		await client.query(
			`INSERT INTO search_tasks (id, profile_id, platform_id, is_active, search_term, search_filters)
			 VALUES (${TASK}, ${PROFILE}, 900, false, 'as shown', '{"work_location":["remote"]}')`
		);
		await client.query(
			`INSERT INTO capability_edits (profile_id, source, capability, target, fields, previous)
			 VALUES (${PROFILE}, 'mcp', 'add_import_task', '{"id":${TASK},"label":"x"}', '{}', '{}')`
		);
	});

	const one = async (query: string) => (await client.query(query)).rows[0];
	const term = async () => (await one('SELECT search_term FROM search_tasks')).search_term;
	const runs = async () => Number((await one('SELECT count(*) FROM search_task_runs')).count);

	const edit = (onlyIf: TaskCondition) =>
		updateImportTask(
			TASK,
			{ search_term: 'something else' },
			{ user: USER, isStaff: false, onlyIf }
		);
	/** A task as its caller read it. */
	const asRead = (id: number, fetch_mode = 'browser', sjsbrowser_api_key: number | null = null) =>
		({ id, platform_id: 900, sjsbrowser_api_key, job_platform: { fetch_mode } }) as never;
	const unchanged: TaskCondition = (task) =>
		task.search_term === 'as shown' ? null : 'It was changed just now.';
	const start = (onlyIf: TaskCondition) =>
		queueImportRun(asRead(TASK, 'feed'), {
			triggeredBy: 'user',
			searchUrl: 'https://jobs.example.com',
			apiKeyId: null,
			demoUserId: null,
			statusMessage: '',
			onlyIf
		});

	/** A condition that holds the lock until it is let go, and says when it has it. */
	function held(condition: TaskCondition) {
		let letGo = () => {};
		let has = () => {};
		const open = new Promise<void>((done) => (letGo = done));
		const locked = new Promise<void>((done) => (has = done));
		const onlyIf: TaskCondition = async (task, tx) => {
			const answer = await condition(task, tx);
			has();
			await open;
			return answer;
		};
		return { onlyIf, locked, letGo };
	}
	/** The other one is at the lock, so it began before the first was done. */
	const someoneWaits = () =>
		vi.waitFor(async () => {
			const waiting = await one(
				`SELECT count(*) FROM pg_stat_activity
				 WHERE datname = '${SCRATCH}' AND wait_event_type = 'Lock'`
			);
			expect(Number(waiting.count)).toBe(1);
		});

	it.each(['running', 'blocked', 'stopping'])('keeps a task whose run is %s', async (status) => {
		const { deleteImportTask } = await import('./delete-task.ts');
		await client.query(
			`INSERT INTO search_task_runs (search_task_id, status, triggered_by) VALUES ($1, $2, 'user')`,
			[TASK, status]
		);
		expect(await deleteImportTask(TASK)).toMatch(/running|still stopping/);
		expect(await runs()).toBe(1);

		await client.query(`UPDATE search_task_runs SET status = 'cancelled'`);
		expect(await deleteImportTask(TASK)).toBeNull();
		expect(await runs()).toBe(0);
	});

	it('keeps a task whose run was forced to stop until the worker has ended it', async () => {
		const { deleteImportTask } = await import('./delete-task.ts');
		const { FORCE_STOPPED, STOPPED_BY_DEVICE_OWNER, STOP_TIMED_OUT } =
			await import('./stop-run.ts');
		const ended = async (message: string) => {
			await client.query('DELETE FROM search_task_runs');
			await client.query(
				`INSERT INTO search_task_runs (search_task_id, status, triggered_by, error_message, finished_at)
				 VALUES ($1, 'cancelled', 'user', $2, now() - interval '10 seconds')`,
				[TASK, message]
			);
		};
		// Forced after somebody else's stop, it keeps their reason.
		for (const message of [STOPPED_BY_DEVICE_OWNER, STOP_TIMED_OUT, FORCE_STOPPED]) {
			await ended(message);
			expect(await deleteImportTask(TASK)).toContain('still stopping');
		}
		// The worker writes its own end over it, as it charges.
		await client.query(`UPDATE search_task_runs SET error_message = 'Cancelled by user'`);
		expect(await deleteImportTask(TASK)).toBeNull();
	});

	it('does not wait for a worker that never answers a forced stop', async () => {
		const { deleteImportTask } = await import('./delete-task.ts');
		const { FORCE_STOPPED } = await import('./stop-run.ts');
		await client.query(
			`INSERT INTO search_task_runs (search_task_id, status, triggered_by, error_message, finished_at)
			 VALUES ($1, 'cancelled', 'user', $2, now() - interval '5 minutes')`,
			[TASK, FORCE_STOPPED]
		);
		expect(await deleteImportTask(TASK)).toBeNull();
	});

	it('does not start what an edit changed first', async () => {
		const first = held(tasks.stillDraft);
		const edited = edit(first.onlyIf);
		await first.locked;
		const started = start(unchanged);
		await someoneWaits();
		first.letGo();

		expect(await edited).toEqual({ ok: true });
		expect(await started).toEqual({ queued: false, refused: 'It was changed just now.' });
		expect(await runs()).toBe(0);
	});

	it('does not put it on a schedule either', async () => {
		const first = held(tasks.stillDraft);
		const edited = edit(first.onlyIf);
		await first.locked;
		const scheduled = updateImportTask(
			TASK,
			{ is_active: true, schedule_interval_hours: 24 },
			{ user: USER, isStaff: false, onlyIf: unchanged }
		);
		await someoneWaits();
		first.letGo();

		await edited;
		expect(await scheduled).toMatchObject({ ok: false, status: 409 });
		expect((await one('SELECT is_active FROM search_tasks')).is_active).toBe(false);
	});

	it.each([
		['edit', () => edit(tasks.stillDraft), { ok: false, status: 409 }],
		['delete', () => tasks.deleteDraftTask(PROFILE, TASK), false]
	])('does not %s what was started first', async (_what, change, refused) => {
		const first = held(unchanged);
		const started = start(first.onlyIf);
		await first.locked;
		const changed = change();
		await someoneWaits();
		first.letGo();

		expect(await started).toMatchObject({ queued: true });
		const outcome = await changed;
		if (typeof refused === 'object') expect(outcome).toMatchObject(refused);
		else expect(outcome).toBe(refused);
		expect(await term()).toBe('as shown');
		expect(await runs()).toBe(1);
	});

	it('refuses a start that read the task while it was something else', async () => {
		const seen: string[] = [];
		const outcome = await startImportRun(TASK, USER, {
			onlyIf: (task) => {
				seen.push(task.search_term ?? '');
				return seen.length === 1 ? 'It was changed just now.' : null;
			}
		});
		expect(outcome).toMatchObject({ ok: false, status: 409 });
		expect(seen).toEqual(['as shown']);
		expect(await runs()).toBe(0);
	});

	it('runs a task once, however many starts of it come in together', async () => {
		const outcomes = await Promise.all([1, 2, 3, 4, 5].map(() => startImportRun(TASK, USER)));
		expect(outcomes.map((run) => run.ok && run.status).sort()).toEqual([
			...Array(4).fill('already_queued'),
			'queued'
		]);
		expect(await runs()).toBe(1);
		expect(addScrapeJob).toHaveBeenCalledOnce();
	});

	it.each([
		['running', { ok: true, status: 'already_running' }],
		['blocked', { ok: true, status: 'already_running' }],
		['stopping', { ok: false, status: 409, error: expect.stringContaining('still stopping') }]
	])('starts none beside a run that is %s', async (status, answer) => {
		await client.query(
			`INSERT INTO search_task_runs (search_task_id, status, triggered_by) VALUES ($1, $2, 'user')`,
			[TASK, status]
		);
		expect(await startImportRun(TASK, USER)).toMatchObject(answer);
		expect(await runs()).toBe(1);
	});

	it('can be started again when its run never reached the queue', async () => {
		addScrapeJob.mockRejectedValueOnce(new Error('redis is gone'));
		await expect(startImportRun(TASK, USER)).rejects.toThrow('redis is gone');
		expect(await one('SELECT status FROM search_tasks')).toEqual({ status: 'idle' });
		expect(await startImportRun(TASK, USER)).toMatchObject({ status: 'queued' });
	});

	describe('settings imported in place of the tasks', () => {
		const replace = async (options = {}) => {
			const { importSettings } = await import('#lib/server/export/settings-import.ts');
			return importSettings(PROFILE, 'owner', { search_tasks: [] } as never, {
				replaceExistingTasks: true,
				applyMatchConfig: false,
				applyEmailDigest: false,
				applySalary: false,
				applyDirectives: false,
				...options
			});
		};
		const run = (status: string) =>
			client.query(
				`INSERT INTO search_task_runs (search_task_id, status, triggered_by)
				 VALUES (${TASK}, $1, 'user')`,
				[status]
			);

		it.each([
			['running', 'is running'],
			['stopping', 'still stopping']
		])('are refused while one is %s, and nothing is deleted', async (status, why) => {
			await run(status);
			await expect(replace()).rejects.toThrow(why);
			expect(await term()).toBe('as shown');
			expect(await runs()).toBe(1);
		});

		it('replace what is not running, and the app’s own copy does so anyway', async () => {
			await run('success');
			expect(await replace()).toMatchObject({ tasksDeleted: 1 });
			await client.query(`INSERT INTO search_tasks (id, profile_id) VALUES (${TASK}, ${PROFILE})`);
			await run('running');
			expect(await replace({ anySite: true })).toMatchObject({ tasksDeleted: 1 });
		});
	});

	it('starts and schedules what was approved, when nothing touched it', async () => {
		const actor = { profileId: PROFILE, isStaff: false };
		const target = { id: PROFILE, label: 'Import Tasks' };
		const fields = {
			'import.task_ids': [TASK],
			'import.run_now': true,
			'import.every_days': 1
		};
		const def = capabilities.start_import_tasks;
		const current = await def.current(target, actor);
		const applied = await def.apply(target, fields, current, actor, {
			approval: { stored: { tasks: [] } }
		} as never);
		expect(applied).toMatchObject({ report: expect.stringContaining('started, and runs every') });
		expect(await runs()).toBe(1);
		expect(await one('SELECT is_active, schedule_interval_hours FROM search_tasks')).toEqual({
			is_active: true,
			schedule_interval_hours: 24
		});
	});

	it('takes a task for a draft only when an agent added it and nothing came of it', async () => {
		const draft = async () => (await tasks.readTaskToEdit(PROFILE, TASK))?.draft;
		expect(await draft()).toBe(true);

		await client.query('UPDATE search_tasks SET schedule_interval_hours = 24');
		expect(await draft()).toBe(false);
		await client.query('UPDATE search_tasks SET schedule_interval_hours = NULL, is_active = true');
		expect(await draft()).toBe(false);

		// One the person added, which an agent has paused.
		await client.query('UPDATE search_tasks SET is_active = false');
		await client.query(`UPDATE capability_edits SET capability = 'edit_import_task'`);
		expect(await draft()).toBe(false);
		expect(await edit(tasks.stillDraft)).toMatchObject({ ok: false, status: 409 });
		expect(await tasks.deleteDraftTask(PROFILE, TASK)).toBe(false);
	});

	describe('several at once on one device', () => {
		const DEVICE = 50;
		beforeEach(async () => {
			await client.query('DELETE FROM api_keys');
			await client.query(
				`INSERT INTO api_keys (id, user_id, name, key_hash)
				 VALUES (${DEVICE}, 'owner', 'Laptop', 'hash')`
			);
			await client.query(
				`INSERT INTO search_tasks (id, profile_id, platform_id)
				 SELECT n, ${PROFILE}, 900 FROM generate_series(11, 16) n`
			);
		});
		const startAll = (pace: { isShared: boolean; mayWait?: boolean }) =>
			Promise.all(
				[11, 12, 13, 14, 15, 16].map((id) =>
					queueImportRun(asRead(id), {
						triggeredBy: 'user',
						searchUrl: 'https://jobs.example.com',
						apiKeyId: DEVICE,
						demoUserId: null,
						statusMessage: '',
						pace: { requesterId: 'owner', ...pace }
					})
				)
			);

		it('lets one in and tells the others to wait', async () => {
			const outcomes = await startAll({ isShared: false });
			expect(outcomes.filter((run) => run.queued)).toHaveLength(1);
			expect(await runs()).toBe(1);
		});

		it('gives each its own turn when they may wait', async () => {
			await startAll({ isShared: false, mayWait: true });
			const { rows } = await client.query(
				'SELECT started_at FROM search_task_runs ORDER BY started_at'
			);
			const starts = rows.map((row) => row.started_at.getTime() as number);
			expect(starts).toHaveLength(6);
			for (const [i, at] of starts.slice(1).entries()) {
				expect(at - starts[i]).toBeGreaterThanOrEqual(180_000);
			}
		});

		it('does not lock up when one task is started twice', async () => {
			const start = (onlyIf?: TaskCondition) =>
				queueImportRun(asRead(11), {
					triggeredBy: 'user',
					searchUrl: 'https://jobs.example.com',
					apiKeyId: DEVICE,
					demoUserId: null,
					statusMessage: '',
					onlyIf
				});
			const waiting = async (starts: number) =>
				vi.waitFor(async () => {
					const { rows } = await admin.query(
						`SELECT count(*)::int AS n FROM pg_stat_activity
						 WHERE datname = '${SCRATCH}' AND wait_event_type = 'Lock'`
					);
					expect(rows[0].n).toBe(starts);
				});

			// Both wait for the device, the one that also locks the task second.
			await client.query('BEGIN');
			await client.query(`SELECT pg_advisory_xact_lock(hashtext('device-runs:${DEVICE}'))`);
			const started = [start()];
			await waiting(1);
			started.push(start(async () => null));
			await waiting(2);
			await client.query('COMMIT');

			expect(await Promise.all(started)).toMatchObject([
				{ queued: true },
				{ queued: false, unfinished: 'waiting' }
			]);
			expect(await runs()).toBe(1);
		});

		describe('a task that waits its turn there', () => {
			const OTHER = 51;
			const moveTo = (id: number | null) =>
				updateImportTask(11, { sjsbrowser_api_key: id }, { user: USER, isStaff: false });
			const device = async () =>
				(await one('SELECT sjsbrowser_api_key FROM search_tasks WHERE id = 11')).sjsbrowser_api_key;
			beforeEach(async () => {
				await client.query(
					`INSERT INTO api_keys (id, user_id, name, key_hash)
					 VALUES (${OTHER}, 'owner', 'Desktop', 'other')`
				);
				await client.query(`UPDATE search_tasks SET sjsbrowser_api_key = ${DEVICE} WHERE id = 11`);
			});
			const startOn = (id: number) =>
				queueImportRun(asRead(11, 'browser', id), {
					triggeredBy: 'user',
					searchUrl: 'https://jobs.example.com',
					apiKeyId: id,
					demoUserId: null,
					statusMessage: ''
				});

			it('keeps its device until it has run', async () => {
				expect(await startOn(DEVICE)).toMatchObject({ queued: true });
				for (const other of [OTHER, null]) {
					expect(await moveTo(other)).toMatchObject({
						ok: false,
						status: 409,
						error: expect.stringContaining('waiting to start')
					});
				}
				expect(await moveTo(DEVICE)).toEqual({ ok: true });
				expect(await device()).toBe(DEVICE);

				await client.query(`UPDATE search_task_runs SET status = 'success'`);
				expect(await moveTo(OTHER)).toEqual({ ok: true });
				expect(await device()).toBe(OTHER);
			});

			it('is not started on the one it was moved from meanwhile', async () => {
				await moveTo(OTHER);
				expect(await startOn(DEVICE)).toMatchObject({
					queued: false,
					refused: expect.stringContaining('another device')
				});
				expect(await runs()).toBe(0);
			});
		});

		it('counts what a person it is shared with takes back, for them alone', async () => {
			const { cancelWaitingRun } = await import('./cancel-waiting.ts');
			const { CANCELLED_BEFORE_START } = await import('./stop-run.ts');
			const { checkDeviceRateBudget } = await import('#lib/server/device-rate-budget.ts');
			const ask = (isShared: boolean) =>
				checkDeviceRateBudget({ apiKeyId: DEVICE, requesterId: 'owner', isShared });
			for (let i = 0; i < 10; i++) {
				expect(await ask(true)).toEqual({ allowed: true });
				await queueImportRun(asRead(11), {
					triggeredBy: 'user',
					searchUrl: 'https://jobs.example.com',
					apiKeyId: DEVICE,
					demoUserId: null,
					statusMessage: ''
				});
				await cancelWaitingRun(11, CANCELLED_BEFORE_START);
			}
			expect(await ask(true)).toMatchObject({ allowed: false, reason: 'sharee_daily' });
			// Its owner is held up by none of them.
			expect(await ask(false)).toEqual({ allowed: true });
		});

		it('still counts the runs of a task that is deleted', async () => {
			const { deleteImportTask } = await import('./delete-task.ts');
			const { checkDeviceRateBudget } = await import('#lib/server/device-rate-budget.ts');
			const ask = (isShared: boolean) =>
				checkDeviceRateBudget({ apiKeyId: DEVICE, requesterId: 'owner', isShared });
			for (let i = 0; i < 10; i++) {
				expect(await ask(true)).toEqual({ allowed: true });
				await queueImportRun(asRead(11), {
					triggeredBy: 'user',
					searchUrl: 'https://jobs.example.com',
					apiKeyId: DEVICE,
					demoUserId: null,
					statusMessage: ''
				});
				// It ran, an hour ago, and the task goes and comes back.
				await client.query(
					`UPDATE search_task_runs SET status = 'success', finished_at = now(),
					   started_at = now() - interval '1 hour'`
				);
				await client.query(
					`UPDATE device_runs SET started_at = now() - interval '1 hour' WHERE run_id IS NOT NULL`
				);
				expect(await deleteImportTask(11)).toBeNull();
				await client.query(
					`INSERT INTO search_tasks (id, profile_id, platform_id) VALUES (11, ${PROFILE}, 900)`
				);
			}
			expect(await runs()).toBe(0);
			expect(await ask(true)).toMatchObject({ allowed: false, reason: 'sharee_daily' });
		});

		it('forgets what is older than a day, and a turn that never came', async () => {
			const { checkDeviceRateBudget } = await import('#lib/server/device-rate-budget.ts');
			await client.query(
				`INSERT INTO device_runs (api_key_id, user_id, started_at)
				 VALUES (${DEVICE}, 'owner', now() - interval '25 hours'),
				        (${DEVICE}, 'owner', now() + interval '10 minutes')`
			);
			// Its task was deleted before the planned moment, so nobody waits for it.
			expect(
				await checkDeviceRateBudget({ apiKeyId: DEVICE, requesterId: 'owner', isShared: false })
			).toEqual({ allowed: true });
			await queueImportRun(asRead(11), {
				triggeredBy: 'user',
				searchUrl: 'https://jobs.example.com',
				apiKeyId: DEVICE,
				demoUserId: null,
				statusMessage: ''
			});
			const { n } = await one('SELECT count(*)::int AS n FROM device_runs');
			expect(n).toBe(2);
		});

		it('counts a run on the device it went to', async () => {
			const { checkDeviceRateBudget, moveRunToDevice } =
				await import('#lib/server/device-rate-budget.ts');
			await client.query(
				`INSERT INTO api_keys (id, user_id, name, key_hash) VALUES (52, 'owner', 'Laptop', 'l')`
			);
			const run = await queueImportRun(asRead(11), {
				triggeredBy: 'user',
				searchUrl: 'https://jobs.example.com',
				apiKeyId: DEVICE,
				demoUserId: null,
				statusMessage: ''
			});
			if (!run.queued) throw new Error('not queued');
			await moveRunToDevice(run.runId, 52);
			const ask = (apiKeyId: number) =>
				checkDeviceRateBudget({ apiKeyId, requesterId: 'owner', isShared: false });
			expect(await ask(DEVICE)).toEqual({ allowed: true });
			expect(await ask(52)).toMatchObject({ allowed: false, reason: 'device_spacing' });
		});

		it('counts a run the device refused for its person, and not for the device', async () => {
			const { checkDeviceRateBudget } = await import('#lib/server/device-rate-budget.ts');
			await client.query(
				`WITH run AS (
				   INSERT INTO search_task_runs
				     (search_task_id, status, failure_kind, triggered_by, api_key_id, started_at, finished_at)
				   SELECT 11, 'error', 'device_owner_only', 'scheduler', ${DEVICE}, now() - interval '1 minute', now()
				   FROM generate_series(1, 10) RETURNING id, api_key_id, started_at
				 )
				 INSERT INTO device_runs (api_key_id, user_id, run_id, started_at)
				 SELECT api_key_id, 'owner', id, started_at FROM run`
			);
			const ask = (isShared: boolean) =>
				checkDeviceRateBudget({ apiKeyId: DEVICE, requesterId: 'owner', isShared });
			expect(await ask(false)).toEqual({ allowed: true });
			expect(await ask(true)).toMatchObject({ allowed: false, reason: 'sharee_daily' });
		});

		it('stops at the daily limit of a person it is shared with', async () => {
			await client.query(
				`WITH run AS (
				   INSERT INTO search_task_runs (search_task_id, status, triggered_by, api_key_id, started_at)
				   SELECT 11, 'success', 'user', ${DEVICE}, now() - n * interval '1 hour'
				   FROM generate_series(1, 8) n RETURNING id, api_key_id, started_at
				 )
				 INSERT INTO device_runs (api_key_id, user_id, run_id, started_at)
				 SELECT api_key_id, 'owner', id, started_at FROM run`
			);
			const outcomes = await startAll({ isShared: true, mayWait: true });
			expect(outcomes.filter((run) => run.queued)).toHaveLength(2);
			expect(await runs()).toBe(10);
		});
	});
});
