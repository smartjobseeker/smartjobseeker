/**
 * Whose rows these routes may touch, against a real database: a scratch one
 * built from the migrations.
 *
 * Their unit tests mock the database, and those mocks answer the same whatever
 * a query asked for, so a lost user, profile or row condition passes them. Here
 * Alex asks, and Robin's rows and Alex's other rows must not have moved. The
 * same for what is below the routes: `#lib/server/__tests__/ownership-db.test.ts`.
 *
 * Needs a Postgres server, see `#lib/test-utils/scratch-db.ts`.
 */
import { drizzle } from 'drizzle-orm/node-postgres';
import { migrate } from 'drizzle-orm/node-postgres/migrator';
import pg from 'pg';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { MIGRATIONS, describeDb, openScratch, urlFor } from '#lib/test-utils/scratch-db.ts';

// oss's test setup mocks the database and the environment for every test;
// this one runs against a real database, so it takes both back.
vi.unmock('#lib/server/db/index.ts');
vi.unmock('#lib/tools/get-env.ts');

const SCRATCH = 'sjs_test_ownership_routes';

const ALEX = 101;
const ALEX_OTHER_PROFILE = 102;
const ROBIN = 201;

const SITE = 9001;
const OTHER_SITE = 9002;

describeDb('whose rows a route may touch', () => {
	let admin: pg.Client;
	let client: pg.Client;
	let app: typeof import('#lib/server/db/index.ts');

	const rows = async (query: string) => (await client.query(query)).rows;

	/** What a route answers Alex, an error it throws included. */
	const asAlex = async (
		handler: unknown,
		body: unknown,
		{ params = {}, query = '' }: { params?: Record<string, string>; query?: string } = {}
	) => {
		const url = new URL(`http://localhost/api${query}`);
		const event = {
			params,
			url,
			locals: { user: { id: 'alex' }, session: null },
			request: new Request(url, { method: 'POST', body: JSON.stringify(body) })
		};
		try {
			const response = await (handler as (e: typeof event) => Promise<Response>)(event);
			return { status: response.status, body: await response.json() };
		} catch (thrown) {
			const { status } = thrown as { status?: number };
			if (!status) throw thrown;
			return { status, body: null };
		}
	};

	beforeAll(async () => {
		admin = await openScratch(SCRATCH);
		client = new pg.Client({ connectionString: urlFor(SCRATCH) });
		await client.connect();
		await migrate(drizzle(client), { migrationsFolder: MIGRATIONS });
		await client.query(`
			INSERT INTO users (id, email, is_approved) VALUES
				('alex', 'alex@example.com', true),
				('robin', 'robin@example.com', true);
			INSERT INTO profiles (id, user_id, title) VALUES
				(${ALEX}, 'alex', 'Backend Developer'),
				(${ALEX_OTHER_PROFILE}, 'alex', 'Tech Writer'),
				(${ROBIN}, 'robin', 'Data Engineer');
			INSERT INTO job_platforms (id, key, name, url, status) VALUES
				(${SITE}, 'a-job-site', 'A job site', 'https://example.com', 'published'),
				(${OTHER_SITE}, 'another-site', 'Another site', 'https://example.org', 'published');
		`);

		// The app's db module reads these when it is first imported.
		process.env.SJS_POSTGRES_URL_HOST = urlFor(SCRATCH);
		process.env.SJS_POSTGRES_URL_DOCKER = urlFor(SCRATCH);
		process.env.SJS_DATABASE_URL = urlFor(SCRATCH);
		app = await import('#lib/server/db/index.ts');
	}, 120_000);

	afterAll(async () => {
		// The app's pools first, or dropping the database kills their connections under them.
		if (app) await Promise.all([app.db.$client.end(), app.dbDirect.$client.end()]);
		await client?.end();
		await admin?.query(`DROP DATABASE IF EXISTS ${SCRATCH} WITH (FORCE)`);
		await admin?.end();
	});

	describe('the match preferences', () => {
		let route: typeof import('../job-preferences/+server');
		const wanted = { job_types: ['Contract'], work_location: ['Remote'] };
		const stored = async () =>
			Object.fromEntries(
				(await rows('SELECT profile_id, job_types FROM match_config')).map((r) => [
					r.profile_id,
					r.job_types
				])
			);
		const before = { [ALEX_OTHER_PROFILE]: ['Part-time'], [ROBIN]: ['Internship'] };

		beforeEach(async () => {
			route = await import('../job-preferences/+server');
			await client.query('TRUNCATE match_config CASCADE');
			await client.query(`INSERT INTO match_config (profile_id, job_types) VALUES
				(${ALEX_OTHER_PROFILE}, '["Part-time"]'), (${ROBIN}, '["Internship"]')`);
		});

		it('are made and changed for the profile named, and no other', async () => {
			expect(await asAlex(route.PUT, { profile_id: ALEX, ...wanted })).toMatchObject({
				status: 200
			});
			expect(await stored()).toEqual({ ...before, [ALEX]: ['Contract'] });

			await asAlex(route.PUT, { profile_id: ALEX, ...wanted, job_types: ['Full-time'] });
			expect(await stored()).toEqual({ ...before, [ALEX]: ['Full-time'] });

			await asAlex(route.PATCH, { profile_id: ALEX, job_types: ['Freelance'] });
			expect(await stored()).toEqual({ ...before, [ALEX]: ['Freelance'] });
		});

		it('are not changed on someone else’s profile', async () => {
			const body = { profile_id: ROBIN, ...wanted };
			expect(await asAlex(route.PUT, body)).toMatchObject({ status: 404 });
			expect(await asAlex(route.PATCH, body)).toMatchObject({ status: 404 });
			expect(await stored()).toEqual(before);
		});

		it('are not patched where the profile has none, whoever else has some', async () => {
			expect(await asAlex(route.PATCH, { profile_id: ALEX, ...wanted })).toMatchObject({
				status: 404
			});
			expect(await stored()).toEqual(before);
		});
	});

	describe('an interview story', () => {
		let route: typeof import('../interview-stories/+server');
		let link: typeof import('../interview-stories/[id]/project/+server');
		const FIRST = 1;
		const SECOND = 2;
		const OTHER_PROFILES = 3;
		const ROBINS = 4;
		/** One of each a story can be about: Alex's have id 1, Robin's id 2. */
		const SUBJECTS = [
			['work_experience', 'work_experience_id'],
			['work_experience_project', 'work_experience_project_id'],
			['side_project', 'side_project_id']
		] as const;

		const stories = () =>
			rows(`SELECT id, title, sort, work_experience_id, work_experience_project_id, side_project_id
				FROM project_stories ORDER BY id`);

		beforeEach(async () => {
			route = await import('../interview-stories/+server');
			link = await import('../interview-stories/[id]/project/+server');
			await client.query(
				'TRUNCATE project_stories, side_projects, work_experience_projects, work_experiences CASCADE'
			);
			await client.query(`
				INSERT INTO work_experiences (id, profile_id, name, position, location, description, summary)
					VALUES (1, ${ALEX}, 'A', 'a', '', '', ''), (2, ${ROBIN}, 'B', 'b', '', '', '');
				INSERT INTO work_experience_projects (id, work_experience_id, name)
					VALUES (1, 1, 'Checkout'), (2, 2, 'Reports');
				INSERT INTO side_projects (id, profile_id, name)
					VALUES (1, ${ALEX}, 'A parser'), (2, ${ROBIN}, 'A game');
				INSERT INTO project_stories (id, profile_id, title, sort) VALUES
					(${FIRST}, ${ALEX}, 'first', 10), (${SECOND}, ${ALEX}, 'second', 11),
					(${OTHER_PROFILES}, ${ALEX_OTHER_PROFILE}, 'other', 20), (${ROBINS}, ${ROBIN}, 'robin’s', 30);
				SELECT setval('project_stories_id_seq', 100);
			`);
		});

		it('is edited alone', async () => {
			const [first, ...others] = await stories();
			const body = { profile_id: ALEX, id: FIRST, title: 'new' };
			expect(await asAlex(route.PUT, body)).toMatchObject({ status: 200 });
			expect(await stories()).toEqual([{ ...first, title: 'new' }, ...others]);
		});

		it('is deleted alone', async () => {
			const [, ...others] = await stories();
			expect(await asAlex(route.DELETE, { profile_id: ALEX, id: FIRST })).toMatchObject({
				status: 200
			});
			expect(await stories()).toEqual(others);
		});

		it('is linked alone', async () => {
			const [first, ...others] = await stories();
			for (const [kind, column] of SUBJECTS) {
				const body = { profile_id: ALEX, kind, project_id: 1 };
				expect(await asAlex(link.PUT, body, { params: { id: `${FIRST}` } })).toMatchObject({
					status: 200
				});
				expect(await stories()).toEqual([{ ...first, [column]: 1 }, ...others]);
			}
		});

		it.each([
			['on someone else’s profile', ROBIN, ROBINS],
			['of someone else, named with one’s own profile', ALEX, ROBINS],
			['of one’s other profile, named with this one', ALEX, OTHER_PROFILES]
		])('is not edited, linked or deleted %s', async (_which, profile_id, id) => {
			const before = await stories();
			expect(await asAlex(route.PUT, { profile_id, id, title: 'mine' })).toMatchObject({
				status: 404
			});
			expect(await asAlex(route.DELETE, { profile_id, id })).toMatchObject({ status: 404 });
			expect(
				await asAlex(
					link.PUT,
					{ profile_id, kind: 'work_experience', project_id: 1 },
					{ params: { id: `${id}` } }
				)
			).toMatchObject({ status: 404 });
			expect(await stories()).toEqual(before);
		});

		it('is added to one’s own profile only', async () => {
			const before = await stories();
			expect(await asAlex(route.POST, { profile_id: ROBIN, title: 'mine' })).toMatchObject({
				status: 404
			});
			expect(await stories()).toEqual(before);

			expect(await asAlex(route.POST, { profile_id: ALEX, title: 'third' })).toMatchObject({
				status: 200,
				// After the profile's own last one, whatever the others' are at.
				body: { story: { title: 'third', profile_id: ALEX, sort: 12 } }
			});
		});

		it.each(SUBJECTS)('is not about someone else’s %s', async (kind, column) => {
			const before = await stories();
			expect(
				await asAlex(route.POST, { profile_id: ALEX, title: 'third', [column]: 2 })
			).toMatchObject({ status: 400 });
			expect(
				await asAlex(
					link.PUT,
					{ profile_id: ALEX, kind, project_id: 2 },
					{ params: { id: `${FIRST}` } }
				)
			).toMatchObject({ status: 400 });
			expect(await stories()).toEqual(before);
		});

		it('is put in order without moving another profile’s', async () => {
			const sorts = async () => (await stories()).map((s) => s.sort);
			expect(
				await asAlex(route.PATCH, { profile_id: ROBIN, order: [ROBINS, FIRST] })
			).toMatchObject({ status: 404 });
			expect(await sorts()).toEqual([10, 11, 20, 30]);

			const order = [ROBINS, SECOND, OTHER_PROFILES, FIRST];
			expect(await asAlex(route.PATCH, { profile_id: ALEX, order })).toMatchObject({ status: 200 });
			expect(await sorts()).toEqual([3, 1, 20, 30]);
		});
	});

	describe('an answer to an import that waits', () => {
		let route: typeof import('../import-tasks/[id]/runs/[runId]/respond/+server');
		const ALEXS_TASK = 1;
		const ALEXS_OTHER_TASK = 2;
		const ROBINS_TASK = 3;
		const answer = (response: string, task: number, run: number) =>
			asAlex(route.POST, { response }, { params: { id: `${task}`, runId: `${run}` } });
		const runs = () =>
			rows('SELECT id, status, user_response FROM search_task_runs ORDER BY id').then((all) =>
				all.map((r) => [r.id, r.status, r.user_response])
			);
		const WAITING = [11, 12, 21, 31].map((id) => [id, 'blocked', null]);

		beforeEach(async () => {
			route = await import('../import-tasks/[id]/runs/[runId]/respond/+server');
			await client.query('TRUNCATE search_tasks CASCADE');
			await client.query(`
				INSERT INTO search_tasks (id, profile_id, status) VALUES
					(${ALEXS_TASK}, ${ALEX}, 'running'), (${ALEXS_OTHER_TASK}, ${ALEX}, 'running'),
					(${ROBINS_TASK}, ${ROBIN}, 'running');
				INSERT INTO search_task_runs (id, search_task_id, status, triggered_by) VALUES
					(11, ${ALEXS_TASK}, 'blocked', 'user'), (12, ${ALEXS_TASK}, 'blocked', 'user'),
					(21, ${ALEXS_OTHER_TASK}, 'blocked', 'user'), (31, ${ROBINS_TASK}, 'blocked', 'user');
			`);
		});

		it('reaches that run and no other', async () => {
			expect(await answer('continue', ALEXS_TASK, 11)).toMatchObject({ status: 200 });
			expect(await runs()).toEqual([[11, 'blocked', 'continue'], ...WAITING.slice(1)]);
		});

		it('stops that run and its task, and no other', async () => {
			expect(await answer('cancel', ALEXS_TASK, 11)).toMatchObject({ status: 200 });
			expect(await runs()).toEqual([[11, 'stopping', 'cancel'], ...WAITING.slice(1)]);
			expect(await rows('SELECT id FROM search_tasks WHERE status = $$stopping$$')).toEqual([
				{ id: ALEXS_TASK }
			]);
		});

		it('is refused for someone else’s import, and for a run of another task', async () => {
			expect(await answer('cancel', ROBINS_TASK, 31)).toMatchObject({ status: 403 });
			expect(await answer('cancel', ALEXS_TASK, 31)).toMatchObject({ status: 404 });
			expect(await answer('cancel', ALEXS_TASK, 21)).toMatchObject({ status: 404 });
			expect(await runs()).toEqual(WAITING);
		});
	});

	describe('an account on a job site', () => {
		let route: typeof import('../platforms/[id]/credentials/+server');
		const FIRST = 1;
		const SECOND = 2;
		const ON_OTHER_SITE = 3;
		const ROBINS = 4;
		const onSite = { params: { id: `${SITE}` } };
		const accounts = async () =>
			Object.fromEntries(
				(await rows('SELECT id, username FROM platform_credentials ORDER BY id')).map((r) => [
					r.id,
					r.username
				])
			);
		const BEFORE = {
			[FIRST]: 'first',
			[SECOND]: 'second',
			[ON_OTHER_SITE]: 'elsewhere',
			[ROBINS]: 'robin’s'
		};
		/** The tasks that still have a sign-in: each uses the account with its own id. */
		const tasksSignedIn = async () =>
			(
				await rows('SELECT id FROM search_tasks WHERE platform_profile_id IS NOT NULL ORDER BY id')
			).map((r) => r.id);
		const remove = (query: string) => asAlex(route.DELETE, {}, { ...onSite, query });

		beforeEach(async () => {
			route = await import('../platforms/[id]/credentials/+server');
			await client.query('TRUNCATE platform_credentials, platform_profiles, search_tasks CASCADE');
			await client.query(`
				INSERT INTO platform_credentials (id, user_id, platform_id, username) VALUES
					(${FIRST}, 'alex', ${SITE}, 'first'), (${SECOND}, 'alex', ${SITE}, 'second'),
					(${ON_OTHER_SITE}, 'alex', ${OTHER_SITE}, 'elsewhere'), (${ROBINS}, 'robin', ${SITE}, 'robin’s');
				INSERT INTO platform_profiles (id, profile_id, platform_id, platform_credential_id, login_error) VALUES
					(${FIRST}, ${ALEX}, ${SITE}, ${FIRST}, 'wrong'), (${SECOND}, ${ALEX}, ${SITE}, ${SECOND}, 'wrong'),
					(${ON_OTHER_SITE}, ${ALEX}, ${OTHER_SITE}, ${ON_OTHER_SITE}, 'wrong'), (${ROBINS}, ${ROBIN}, ${SITE}, ${ROBINS}, 'wrong'),
					(5, ${ALEX_OTHER_PROFILE}, ${SITE}, ${FIRST}, 'wrong');
				INSERT INTO search_tasks (id, profile_id, platform_profile_id) VALUES
					(${FIRST}, ${ALEX}, ${FIRST}), (${SECOND}, ${ALEX}, ${SECOND}),
					(${ON_OTHER_SITE}, ${ALEX}, ${ON_OTHER_SITE}), (${ROBINS}, ${ROBIN}, ${ROBINS});
				SELECT setval('platform_credentials_id_seq', 100);
			`);
		});

		it('is listed to its own user, for that site', async () => {
			const { body } = await asAlex(route.GET, undefined, {
				...onSite,
				query: `?profileId=${ALEX}`
			});
			expect(body.map((a: { id: number }) => a.id).sort()).toEqual([FIRST, SECOND]);
		});

		it('is changed alone, and only this profile’s sign-in error on it goes', async () => {
			const body = { profileId: ALEX, credentialId: FIRST, username: 'new' };
			expect(await asAlex(route.PUT, body, onSite)).toMatchObject({ status: 200 });
			expect(await accounts()).toEqual({ ...BEFORE, [FIRST]: 'new' });
			expect(await rows('SELECT id FROM platform_profiles WHERE login_error IS NULL')).toEqual([
				{ id: FIRST }
			]);
		});

		it('is added for the user who asks', async () => {
			const { body } = await asAlex(route.PUT, { profileId: ALEX, username: 'third' }, onSite);
			expect(await accounts()).toEqual({ ...BEFORE, [body.id]: 'third' });
			expect(
				await rows(`SELECT user_id, platform_id FROM platform_credentials WHERE id = ${body.id}`)
			).toEqual([{ user_id: 'alex', platform_id: SITE }]);
		});

		it('is removed alone, and only its own task loses its sign-in', async () => {
			expect(await remove(`?profileId=${ALEX}&credentialId=${FIRST}`)).toMatchObject({
				status: 200
			});
			const { [FIRST]: _gone, ...left } = BEFORE;
			expect(await accounts()).toEqual(left);
			expect(await tasksSignedIn()).toEqual([SECOND, ON_OTHER_SITE, ROBINS]);
		});

		it('is removed with the user’s others on that site when none is named', async () => {
			expect(await remove(`?profileId=${ALEX}`)).toMatchObject({ status: 200 });
			expect(await accounts()).toEqual({ [ON_OTHER_SITE]: 'elsewhere', [ROBINS]: 'robin’s' });
			expect(await tasksSignedIn()).toEqual([ON_OTHER_SITE, ROBINS]);
		});

		it('of someone else, or on another site, is neither changed nor removed', async () => {
			for (const credentialId of [ROBINS, ON_OTHER_SITE]) {
				const body = { profileId: ALEX, credentialId, username: 'mine' };
				expect(await asAlex(route.PUT, body, onSite)).toMatchObject({ status: 404 });
				expect(await remove(`?profileId=${ALEX}&credentialId=${credentialId}`)).toMatchObject({
					status: 404
				});
			}
			expect(await accounts()).toEqual(BEFORE);
			expect(await tasksSignedIn()).toEqual([FIRST, SECOND, ON_OTHER_SITE, ROBINS]);
		});

		it('is not reached through someone else’s profile', async () => {
			const body = { profileId: ROBIN, username: 'mine' };
			expect(await asAlex(route.PUT, body, onSite)).toMatchObject({ status: 403 });
			expect(await remove(`?profileId=${ROBIN}`)).toMatchObject({ status: 403 });
			const listed = await asAlex(route.GET, undefined, {
				...onSite,
				query: `?profileId=${ROBIN}`
			});
			expect(listed.status).toBe(403);
			expect(await accounts()).toEqual(BEFORE);
		});
	});
});
