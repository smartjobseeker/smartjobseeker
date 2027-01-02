/**
 * The row of daily jobs among the imports, against a real database: what it
 * found last, what it still needs, and that it is absent where it is off.
 *
 * Needs a Postgres server it may create a database on; see scratch-db.ts.
 */
import { drizzle } from 'drizzle-orm/node-postgres';
import { migrate } from 'drizzle-orm/node-postgres/migrator';
import pg from 'pg';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { describeDb, MIGRATIONS, openScratch, urlFor } from '#lib/test-utils/scratch-db.ts';

vi.unmock('#lib/server/db/index.ts');
vi.unmock('#lib/tools/get-env.ts');

const SCRATCH = 'sjs_test_daily_picks';
const PROFILE = 101;

describeDb('dailyPicks', () => {
	let admin: pg.Client;
	let client: pg.Client;
	let sources: typeof import('./daily-picks-sources.ts');
	let picks: () => ReturnType<typeof import('./daily-picks.ts').dailyPicks>;

	beforeAll(async () => {
		admin = await openScratch(SCRATCH);
		client = new pg.Client({ connectionString: urlFor(SCRATCH) });
		await client.connect();
		await migrate(drizzle(client), { migrationsFolder: MIGRATIONS });
		await client.query(`
			INSERT INTO users (id, email, is_approved) VALUES ('owner', 'owner@example.com', true);
			INSERT INTO profiles (id, user_id, title) VALUES (${PROFILE}, 'owner', 'Developer');
			INSERT INTO jobs (id, title) SELECT n, 'Job ' || n FROM generate_series(1, 5) n;
			INSERT INTO job_importers (job_id, profile_id, source, date_created) VALUES
				(1, ${PROFILE}, 'corpus', '2027-01-01T03:00:00Z'),
				(2, ${PROFILE}, 'corpus', '2027-01-02T03:00:00Z'),
				(3, ${PROFILE}, 'corpus', '2027-01-02T03:10:00Z'),
				(4, ${PROFILE}, 'task', '2027-01-02T09:00:00Z');
		`);
		process.env.SJS_POSTGRES_URL_HOST = urlFor(SCRATCH);
		process.env.SJS_POSTGRES_URL_DOCKER = urlFor(SCRATCH);
		process.env.SJS_DATABASE_URL = urlFor(SCRATCH);
		const { dailyPicks } = await import('./daily-picks.ts');
		picks = () => dailyPicks(PROFILE, 'owner');
		sources = await import('./daily-picks-sources.ts');
	}, 120_000);

	beforeEach(() => vi.stubEnv('SJS_CORPUS_PICKS', 'on'));
	afterEach(() => vi.unstubAllEnvs());
	afterAll(async () => {
		await client?.end();
		await admin?.query(`DROP DATABASE IF EXISTS ${SCRATCH} WITH (FORCE)`);
		await admin?.end();
	});

	it('is absent on a server that finds none', async () => {
		vi.stubEnv('SJS_CORPUS_PICKS', '');
		expect(await picks()).toBeNull();
	});

	it('counts the last night only, and no import of their own', async () => {
		expect((await picks())?.last).toEqual({ at: new Date('2027-01-02T03:10:00Z'), jobs: 2 });
	});

	it('asks for preferences, then for skills', async () => {
		expect((await picks())?.needs).toBe('preferences');
		await client.query(
			`UPDATE match_config SET job_types = '["fulltime"]', work_location = '["remote"]'`
		);
		expect((await picks())?.needs).toBe('skills');
		await client.query(`
			INSERT INTO tech_skill_categories (id, name, profile_id) VALUES (1, 'Code', ${PROFILE});
			INSERT INTO tech_skills (name, category_id) VALUES ('React', 1);
		`);
		expect((await picks())?.needs).toBeNull();
	});

	it('starts with a batch on a profile that had none, once for a free account', async () => {
		const { dailyPicks } = await import('./daily-picks.ts');
		await client.query(
			`INSERT INTO profiles (id, user_id, title) VALUES (102, 'owner', 'Designer')`
		);
		const next = async () => (await dailyPicks(102, 'owner'))?.startsWithBatch;
		expect((await picks())?.startsWithBatch).toBe(false);
		expect(await next()).toBe(true);
		await client.query(`UPDATE users SET first_picks_at = now()`);
		expect(await next()).toBe(false);
	});

	it('says that they pause when nobody comes back', async () => {
		await client.query(`UPDATE users SET last_seen_at = now()`);
		expect((await picks())?.pausesWhenAway).toBe(true);
		await client.query(`
			INSERT INTO subscriptions (user_id, stripe_subscription_id, stripe_price_id, plan, status,
				current_period_start, current_period_end)
			VALUES ('owner', 'pass_pi_1', 'price', 'plus', 'active', now() - interval '1 day', now() + interval '30 days')
		`);
		// Cloud's billing, where the dev container has it; oss knows one plan.
		const { getActiveSubscription } = await import('#lib/server/billing/subscription.ts');
		const paid = (await getActiveSubscription('owner')).plan !== 'free';
		expect((await picks())?.pausesWhenAway).toBe(!paid);
	});

	describe('where they come from', () => {
		beforeAll(async () => {
			await client.query(`
				DELETE FROM ats_boards;
				INSERT INTO ats_boards (id, provider, slug, company_name, status, posting_count) VALUES
					(1, 'greenhouse', 'acme', 'Acme 100% Robots', 'live', 30),
					(2, 'lever', 'blue-river-labs', NULL, 'throttled', 5),
					(3, 'ashby', 'closedshop', 'Closed Shop', 'gone', 90),
					(4, 'lever', 'Jobgether', NULL, 'live', 900),
					(5, 'jobicy', 'jobicy', 'Jobicy', 'live', 40);
				INSERT INTO ats_postings
					(board_id, external_id, title, company_name, content_text, source_url, raw, closed_at)
				SELECT board, n, 'Developer', company, 'x', 'https://example.com/' || n, '{}', closed
				FROM (VALUES
					(2, 'a', 'Blue River Labs', NULL::timestamptz),
					(2, 'b', 'Blue River Labs', NULL),
					(2, 'c', 'Blue River Labs', now()),
					(5, 'd', 'Somebody', NULL)
				) AS p (board, n, company, closed);
			`);
		});

		it('lists what is read, without agencies and what is gone, and counts open jobs', async () => {
			const { careerSites, boards } = await sources.jobSources();
			expect(careerSites.map(({ id, name, openings }) => [id, name, openings])).toEqual([
				[2, 'Blue River Labs', 2],
				[1, 'Acme 100% Robots', 0]
			]);
			expect(careerSites[0].url).toBe('https://jobs.lever.co/blue-river-labs');
			expect(boards.map(({ name, openings }) => [name, openings])).toEqual([['Jobicy', 1]]);
		});

		it('keeps the answer for an hour', async () => {
			const now = Date.now();
			const first = sources.jobSources(now);
			expect(sources.jobSources(now + 60_000)).toBe(first);
			expect(sources.jobSources(now + 2 * 3_600_000)).not.toBe(first);
		});

		it.each([
			['river labs', [2]],
			['BlueRiver', [2]],
			['100%', [1]],
			['%', [1]],
			['', [2, 1]],
			['jobgether', []]
		])('finds a company by "%s"', async (search, ids) => {
			const { careerSites } = await sources.jobSources();
			expect(sources.findSites(careerSites, search).map((site) => site.id)).toEqual(ids);
		});
	});
});
