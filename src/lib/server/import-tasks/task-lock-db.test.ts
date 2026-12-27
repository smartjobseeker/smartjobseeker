/**
 * An agent's edit of a draft and the start of the same task, meeting, against a
 * real database: a scratch one built from the migrations. Whichever comes first,
 * no run may search for something the applicant did not see. It is the locks that
 * decide, so none of it shows without a database.
 *
 * And runs asked for at the same moment on one device, which are counted under a
 * lock for the same reason.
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
import type { TaskCondition } from './task-lock.ts';

// oss's test setup mocks the database and the environment for every test;
// this one runs against a real database, so it takes both back.
vi.unmock('#lib/server/db/index.ts');
vi.unmock('#lib/tools/get-env.ts');
vi.mock('#lib/server/queue/scraper-queue.ts', () => ({
	addScrapeJob: async () => ({ id: 'job' }),
	getActiveJobForSearch: async () => undefined,
	getWaitingJobForSearch: async () => undefined
}));

const SCRATCH = 'sjs_test_import_task_lock';
const baseUrl = process.env.SJS_POSTGRES_URL_HOST;
const urlFor = (database: string) => {
	const u = new URL(baseUrl!);
	u.pathname = `/${database}`;
	return u.toString();
};

async function reachable(url: string) {
	const probe = new pg.Client({ connectionString: url });
	try {
		await probe.connect();
	} catch {
		return false;
	}
	await probe.end();
	return true;
}
const describeDb = baseUrl && (await reachable(urlFor('postgres'))) ? describe : describe.skip;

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
		admin = new pg.Client({ connectionString: urlFor('postgres') });
		await admin.connect();
		await admin.query(`DROP DATABASE IF EXISTS ${SCRATCH} WITH (FORCE)`);
		await admin.query(`CREATE DATABASE ${SCRATCH}`);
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
	const unchanged: TaskCondition = (task) =>
		task.search_term === 'as shown' ? null : 'It was changed just now.';
	const start = (onlyIf: TaskCondition) =>
		queueImportRun({ id: TASK, platform_id: 900, job_platform: { fetch_mode: 'feed' } } as never, {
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
					queueImportRun({ id, platform_id: 900, job_platform: null } as never, {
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
				queueImportRun({ id: 11, platform_id: 900, job_platform: null } as never, {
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

			expect(await Promise.all(started)).toMatchObject([{ queued: true }, { queued: true }]);
		});

		it('stops at the daily limit of a person it is shared with', async () => {
			await client.query(
				`INSERT INTO search_task_runs (search_task_id, status, triggered_by, api_key_id, started_at)
				 SELECT 11, 'success', 'user', ${DEVICE}, now() - n * interval '1 hour'
				 FROM generate_series(1, 8) n`
			);
			const outcomes = await startAll({ isShared: true, mayWait: true });
			expect(outcomes.filter((run) => run.queued)).toHaveLength(2);
			expect(await runs()).toBe(10);
		});
	});
});
