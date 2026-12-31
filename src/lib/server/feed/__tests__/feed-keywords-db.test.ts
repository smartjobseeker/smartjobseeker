/**
 * Which postings the keywords of a feed search find, and in which order.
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

const SCRATCH = 'sjs_test_feed_keywords';

describeDb('the keywords of a feed search', () => {
	let admin: pg.Client;
	let client: pg.Client;
	let find: (search_term: string) => Promise<string[]>;
	let count: (search_term: string) => Promise<unknown>;

	beforeAll(async () => {
		admin = await openScratch(SCRATCH);
		client = new pg.Client({ connectionString: urlFor(SCRATCH) });
		await client.connect();
		await migrate(drizzle(client), { migrationsFolder: MIGRATIONS });
		// The newest first, so an order by date alone would be the other way round.
		await client.query(`
			INSERT INTO ats_postings
				(board_id, external_id, title, content_text, source_url, published_at, raw)
			SELECT (SELECT id FROM ats_boards WHERE provider = 'jobicy'), x.title, x.title, x.content,
				'https://example.com/' || x.n, now() - make_interval(days => 10 - x.n), '{}'
			FROM (VALUES
				(1, 'Frontend Developer', 'React'),
				(2, 'Front-end Engineer', 'React'),
				(3, 'Software Engineer', 'Our front end is in Vue'),
				(4, 'Product Owner', 'With a frontend developer'),
				(5, 'Marketing Manager', 'Text')
			) AS x (n, title, content);
		`);
		process.env.SJS_POSTGRES_URL_HOST = urlFor(SCRATCH);
		process.env.SJS_POSTGRES_URL_DOCKER = urlFor(SCRATCH);
		process.env.SJS_DATABASE_URL = urlFor(SCRATCH);
		const { countPostings, queryPostings } = await import('../postings.js');
		const { feedCriteriaFrom } = await import('../feed-query.js');
		const criteria = (search_term: string) =>
			feedCriteriaFrom({
				search_term,
				search_location: null,
				search_filters: null,
				max_jobs: null
			});
		count = async (search_term) =>
			Object.fromEntries(await countPostings(criteria(search_term), 101, ['jobicy', 'remoteok']));
		find = async (search_term) => {
			const hits = await queryPostings(criteria(search_term), 101, false, 'jobicy');
			return hits.map((hit) => hit.title);
		};
	}, 120_000);

	afterAll(async () => {
		await client?.end();
		await admin?.query(`DROP DATABASE IF EXISTS ${SCRATCH} WITH (FORCE)`);
		await admin?.end();
	});

	it('finds other ways to write a title, but not in the text, titles first', async () => {
		const found = await find('frontend developer');
		expect(found.slice(0, 2).sort()).toEqual(['Front-end Engineer', 'Frontend Developer']);
		expect(found.slice(2)).toEqual(['Product Owner']);
	});

	it('still looks for the other words in the text', async () => {
		expect((await find('frontend developer react')).sort()).toEqual([
			'Front-end Engineer',
			'Frontend Developer'
		]);
	});

	it('searches for exactly what is in quotes', async () => {
		expect(await find('"frontend developer"')).toEqual(['Frontend Developer', 'Product Owner']);
	});

	it('finds nothing for a word no posting has', async () => {
		expect(await find('frontend developer cobol')).toEqual([]);
	});

	it('counts the same postings, per site, and those of the last week', async () => {
		// Posted 9, 8 and 6 days ago.
		expect(await count('frontend developer')).toEqual({
			jobicy: { jobs: 3, thisWeek: 1, inTitle: 2 },
			remoteok: { jobs: 0, thisWeek: 0, inTitle: 0 }
		});
		// Only in the text of two of them.
		expect(await count('react')).toMatchObject({ jobicy: { jobs: 2, inTitle: 0 } });
		// "Engineer" alone is not "react developer".
		expect(await count('react developer')).toMatchObject({ jobicy: { jobs: 2, inTitle: 0 } });
		expect(await count('frontend developer react')).toMatchObject({
			jobicy: { jobs: 2, inTitle: 2 }
		});
		expect(await count('marketing manager')).toMatchObject({ jobicy: { jobs: 1, inTitle: 1 } });
		expect(await count('')).toMatchObject({ jobicy: { jobs: 5, inTitle: null } });
	});
});
