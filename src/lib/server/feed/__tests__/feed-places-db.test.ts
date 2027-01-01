/**
 * Which postings a feed search takes by their place, and where it looks when
 * the task names none.
 *
 * Needs a Postgres server it may create a database on; see scratch-db.ts.
 */
import { drizzle } from 'drizzle-orm/node-postgres';
import { migrate } from 'drizzle-orm/node-postgres/migrator';
import pg from 'pg';
import { afterAll, beforeAll, expect, it, vi } from 'vitest';
import { describeDb, MIGRATIONS, openScratch, urlFor } from '#lib/test-utils/scratch-db.ts';

vi.unmock('#lib/server/db/index.ts');
vi.unmock('#lib/tools/get-env.ts');

const SCRATCH = 'sjs_test_feed_places';

describeDb('the places of a feed search', () => {
	let admin: pg.Client;
	let client: pg.Client;
	let find: (where: string | null) => Promise<string[]>;

	beforeAll(async () => {
		admin = await openScratch(SCRATCH);
		client = new pg.Client({ connectionString: urlFor(SCRATCH) });
		await client.connect();
		await migrate(drizzle(client), { migrationsFolder: MIGRATIONS });
		await client.query(`
			INSERT INTO users (id, email, is_approved) VALUES ('alex', 'alex@example.com', true);
			INSERT INTO profiles (id, user_id, title, location) VALUES (101, 'alex', 'A', 'Netherlands');
			INSERT INTO match_config (profile_id) VALUES (101);
			INSERT INTO ats_postings
				(board_id, external_id, title, content_text, source_url, work_location, country_codes, region_countries, raw)
			SELECT (SELECT id FROM ats_boards WHERE provider = 'jobicy'), x.id, x.id, 'text',
				'https://example.com/' || x.id, x.mode, x.countries::text[], x.region::text[], '{}'
			FROM (VALUES
				('home', 'remote', '{NL,GB}', '{}'),
				('home office', 'onsite', '{NL}', '{}'),
				('home region', 'remote', '{}', '{NL,DE}'),
				('worldwide', 'remote', '{}', '{}'),
				('abroad', 'remote', '{US}', '{}'),
				('abroad region', 'remote', '{}', '{BR,AR}'),
				('abroad office', 'onsite', '{US}', '{}')
			) AS x (id, mode, countries, region);
		`);
		process.env.SJS_POSTGRES_URL_HOST = urlFor(SCRATCH);
		process.env.SJS_POSTGRES_URL_DOCKER = urlFor(SCRATCH);
		process.env.SJS_DATABASE_URL = urlFor(SCRATCH);
		const { queryPostings } = await import('../postings.js');
		const { feedCriteriaFrom, withReach } = await import('../feed-query.js');
		const { readReach } = await import('#lib/server/job/preference-fit-store.ts');
		find = async (search_location) => {
			const task = { search_term: null, search_location, search_filters: null, max_jobs: null };
			const criteria = withReach(feedCriteriaFrom(task), await readReach(101));
			const hits = await queryPostings(criteria, 101, false, 'jobicy');
			return hits.map((hit) => hit.title).sort();
		};
	}, 120_000);

	afterAll(async () => {
		await client?.end();
		await admin?.query(`DROP DATABASE IF EXISTS ${SCRATCH} WITH (FORCE)`);
		await admin?.end();
	});

	const REACHABLE = ['home', 'home office', 'home region', 'worldwide'];

	it('leaves out remote jobs held to other countries', async () => {
		expect(await find('Netherlands, remote')).toEqual(REACHABLE);
	});

	it('looks in the own country when the task names no place', async () => {
		expect(await find(null)).toEqual(REACHABLE);
	});

	it('takes only the places picked without the worldwide box', async () => {
		expect(await find('United States')).toEqual(['abroad', 'abroad office']);
	});

	it('takes remote jobs abroad, not offices, once the preferences ask for them', async () => {
		await client.query('UPDATE match_config SET remote_abroad = true');
		expect(await find('Netherlands, remote')).toEqual(
			['abroad', 'abroad region', ...REACHABLE].sort()
		);
	});
});
