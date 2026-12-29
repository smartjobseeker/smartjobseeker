/**
 * Who may set up a site, how often, and what the page is told of it.
 *
 * Needs a Postgres server it may create a database on; see scratch-db.ts.
 */
import { drizzle } from 'drizzle-orm/node-postgres';
import { migrate } from 'drizzle-orm/node-postgres/migrator';
import pg from 'pg';
import { afterAll, beforeAll, beforeEach, expect, it, vi } from 'vitest';
import { SITE_SETUPS_A_DAY } from '#lib/import-tasks/site-setup.ts';
import { describeDb, MIGRATIONS, openScratch, urlFor } from '#lib/test-utils/scratch-db.ts';

vi.unmock('#lib/server/db/index.ts');
vi.unmock('#lib/tools/get-env.ts');

const world = vi.hoisted(() => ({
	connected: true,
	shared: false,
	credits: 1000,
	browserImport: true,
	queued: [] as number[]
}));
// What this install can do must not come from where the test runs.
vi.mock('#lib/server/config.ts', () => ({
	config: {
		browserProvider: 'tunnel',
		get browserImport() {
			return world.browserImport;
		}
	}
}));
vi.mock('#lib/server/sjs-browser-status.ts', () => {
	const device = async () =>
		world.connected ? { apiKeyId: 3, apiKeyName: 'Laptop', isShared: world.shared } : null;
	return { getPreferredDevice: device, getDeviceById: device };
});
vi.mock('#lib/server/billing/credits.ts', () => ({
	getBalance: async () => ({ available: world.credits }),
	outOfCreditsMessage: () => 'Out of usage.'
}));
vi.mock('#lib/server/worker/out-of-credits-notice.ts', () => ({ notifyOutOfCredits: vi.fn() }));
vi.mock('#lib/server/queue/scraper-queue.ts', () => ({}));
vi.mock('#lib/server/import-tasks/cancel-waiting.ts', () => ({}));
vi.mock('#lib/server/queue/search-form-probe-queue.ts', () => ({
	addSearchFormProbeJob: async ({ discoveryRunId }: { discoveryRunId: number }) => {
		world.queued.push(discoveryRunId);
		return { id: `discovery-${discoveryRunId}` };
	}
}));

const SCRATCH = 'sjs_test_site_setup';
const TASK = 7;
const SITE = 900;
const alex = { id: 'alex' };

describeDb('setting up a site', () => {
	let admin: pg.Client;
	let client: pg.Client;
	let setup: typeof import('./site-setup.ts');

	beforeAll(async () => {
		admin = await openScratch(SCRATCH);
		client = new pg.Client({ connectionString: urlFor(SCRATCH) });
		await client.connect();
		await migrate(drizzle(client), { migrationsFolder: MIGRATIONS });
		await client.query(`
			INSERT INTO users (id, email, is_approved) VALUES
				('alex', 'alex@example.com', true), ('sam', 'sam@example.com', true);
			INSERT INTO profiles (id, user_id, title) VALUES (101, 'alex', 'A'), (102, 'sam', 'S');
		`);
		process.env.SJS_POSTGRES_URL_HOST = urlFor(SCRATCH);
		process.env.SJS_POSTGRES_URL_DOCKER = urlFor(SCRATCH);
		process.env.SJS_DATABASE_URL = urlFor(SCRATCH);
		setup = await import('./site-setup.ts');
	}, 120_000);

	afterAll(async () => {
		await client?.end();
		await admin?.query(`DROP DATABASE IF EXISTS ${SCRATCH} WITH (FORCE)`);
		await admin?.end();
	});

	beforeEach(async () => {
		Object.assign(world, {
			connected: true,
			shared: false,
			credits: 1000,
			browserImport: true,
			queued: []
		});
		await client.query('DELETE FROM search_tasks');
		await client.query('DELETE FROM job_platforms');
		await client.query(`
			INSERT INTO job_platforms (id, key, name, url, search_page_url, status, created_by_user_id)
				VALUES (${SITE}, 'example', 'Example', 'https://board.example.com',
				        'https://board.example.com/jobs', 'draft', 'alex');
			INSERT INTO search_tasks (id, profile_id, platform_id, browser_provider)
				VALUES (${TASK}, 101, ${SITE}, 'tunnel');
		`);
	});

	const start = async (user: Parameters<typeof setup.startSiteSetup>[1] = alex) => {
		const outcome = await setup.startSiteSetup(TASK, user);
		return outcome.ok ? 200 : outcome.status;
	};
	const finishAll = (set = `status = 'success'`) =>
		client.query(`UPDATE search_form_probe_runs SET ${set}`);

	it('queues a check of the page, on their device', async () => {
		expect(await start()).toBe(200);
		const { rows } = await client.query('SELECT * FROM search_form_probe_runs');
		expect(rows).toEqual([
			expect.objectContaining({
				id: world.queued[0],
				kind: 'site_check',
				search_task_id: TASK,
				triggered_by_user_id: 'alex',
				sjsbrowser_api_key_id: 3,
				target_url: 'https://board.example.com/jobs'
			})
		]);
		expect(await setup.lastSiteSetup(TASK, SITE)).toMatchObject({ status: 'working' });
	});

	it('refuses a site that is not theirs alone', async () => {
		await client.query(`UPDATE job_platforms SET status = 'published'`);
		expect(await start()).toBe(403);
		await client.query(`UPDATE job_platforms SET status = 'draft', created_by_user_id = 'sam'`);
		expect(await start()).toBe(403);
		await client.query(`UPDATE job_platforms SET created_by_user_id = 'alex'`);
		await client.query(
			`INSERT INTO search_tasks (id, profile_id, platform_id) VALUES (8, 102, ${SITE})`
		);
		expect(await start()).toBe(403);
		expect(world.queued).toEqual([]);
	});

	it("refuses somebody else's task, a demo, and an account without usage left", async () => {
		expect(await start({ id: 'sam' })).toBe(403);
		expect(await start({ id: 'alex', is_demo: true })).toBe(403);
		world.credits = 0;
		expect(await start()).toBe(403);
		expect(world.queued).toEqual([]);
	});

	it('refuses without a device, and an address inside a network', async () => {
		world.connected = false;
		expect(await start()).toBe(400);
		world.connected = true;
		await client.query(`UPDATE job_platforms SET search_page_url = 'http://192.168.1.1/'`);
		expect(await start()).toBe(400);
	});

	it('refuses on an install that does not import through a browser', async () => {
		world.browserImport = false;
		expect(await start()).toBe(400);
		expect(world.queued).toEqual([]);
	});

	it('does one at a time, also for two clicks at once', async () => {
		expect((await Promise.all([start(), start()])).sort()).toEqual([200, 409]);
		await finishAll();
		expect(await start()).toBe(200);
	});

	it('stops at the daily number, and starts again the day after', async () => {
		for (let i = 0; i < SITE_SETUPS_A_DAY; i++) {
			expect(await start()).toBe(200);
			await finishAll();
		}
		expect(await start()).toBe(429);
		await finishAll(`started_at = now() - interval '25 hours'`);
		expect(await start()).toBe(200);
	});

	it('gives up on one whose worker is gone', async () => {
		await start();
		await finishAll(`status = 'running', started_at = now() - interval '11 minutes'`);
		expect(await setup.lastSiteSetup(TASK, SITE)).toMatchObject({ status: 'failed' });
		expect(await start()).toBe(200);
	});

	it('refuses a device somebody shared with them', async () => {
		world.shared = true;
		expect(await start()).toBe(403);
		expect(world.queued).toEqual([]);
	});

	it('outlives its task, so deleting the task neither frees the one running nor resets the count', async () => {
		expect(await start()).toBe(200);
		await client.query('DELETE FROM search_tasks');
		const { rows } = await client.query('SELECT search_task_id FROM search_form_probe_runs');
		expect(rows).toEqual([{ search_task_id: null }]);

		await client.query(
			`INSERT INTO search_tasks (id, profile_id, platform_id, browser_provider)
				VALUES (${TASK}, 101, ${SITE}, 'tunnel')`
		);
		expect(await start()).toBe(409);
		await finishAll();
		for (let i = 1; i < SITE_SETUPS_A_DAY; i++) {
			expect(await start()).toBe(200);
			await finishAll();
			await client.query('DELETE FROM search_tasks');
			await client.query(
				`INSERT INTO search_tasks (id, profile_id, platform_id, browser_provider)
					VALUES (${TASK}, 101, ${SITE}, 'tunnel')`
			);
		}
		expect(await start()).toBe(429);
	});

	it("deletes a deleted task's setups after a day, and keeps an admin's checks", async () => {
		await client.query(`UPDATE users SET is_admin = (id = 'sam')`);
		await client.query(`
			INSERT INTO search_form_probe_runs
				(platform_id, kind, search_task_id, target_url, status, triggered_by_user_id, started_at)
			VALUES
				(${SITE}, 'site_check', NULL, 'https://a', 'success', 'alex', now() - interval '25 hours'),
				(${SITE}, 'site_check', NULL, 'https://b', 'success', 'alex', now() - interval '1 hour'),
				(${SITE}, 'site_check', ${TASK}, 'https://c', 'success', 'alex', now() - interval '25 hours'),
				(${SITE}, 'site_check', NULL, 'https://d', 'success', 'sam', now() - interval '25 hours')
		`);
		expect(await setup.pruneOrphanedSiteSetups()).toBe(1);
		const { rows } = await client.query(
			'SELECT target_url FROM search_form_probe_runs ORDER BY target_url'
		);
		expect(rows.map((r) => r.target_url)).toEqual(['https://b', 'https://c', 'https://d']);
		await client.query('UPDATE users SET is_admin = false');
	});
});
