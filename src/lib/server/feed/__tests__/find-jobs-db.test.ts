/**
 * What a feed run imports with the match settings as its limit, and how it looks
 * further when it finds next to nothing.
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

const SCRATCH = 'sjs_test_find_jobs';
const ANY = { work_location: [], job_types: [], experience_levels: [] };

describeDb('the jobs of a feed run', () => {
	let admin: pg.Client;
	let client: pg.Client;
	let find: (
		term: string,
		settings: typeof ANY | Record<string, string[]>,
		filters?: Record<string, string | string[]>,
		mayLoosen?: boolean,
		skipExisting?: boolean
	) => Promise<{ titles: string[]; notes: string[] }>;

	beforeAll(async () => {
		admin = await openScratch(SCRATCH);
		client = new pg.Client({ connectionString: urlFor(SCRATCH) });
		await client.connect();
		await migrate(drizzle(client), { migrationsFolder: MIGRATIONS });
		await client.query(`
			INSERT INTO ats_postings
				(board_id, external_id, title, content_text, source_url, published_at, work_location,
				 experience_level, hours_commitment, employment_type, raw)
			SELECT (SELECT id FROM ats_boards WHERE provider = 'jobicy'), x.title, x.title, x.word,
				'https://example.com/' || md5(x.title), now() - make_interval(days => x.age), x.mode,
				x.level, x.hours, x.employment, '{}'
			FROM (VALUES
				('Developer', 'level', 1, NULL, NULL, NULL, NULL),
				('Junior Developer', 'level', 1, NULL, NULL, NULL, NULL),
				('Junior / Senior Developer', 'level', 1, NULL, NULL, NULL, NULL),
				('Senior Developer', 'level', 1, NULL, NULL, NULL, NULL),
				('Developer, mid', 'level', 1, NULL, 'mid', NULL, NULL),
				('Developer, lead', 'level', 1, NULL, 'lead', NULL, NULL),
				('Senior Living Cook', 'level', 1, NULL, NULL, NULL, NULL),
				('Says nothing', 'type', 1, NULL, NULL, NULL, NULL),
				('Full-time', 'type', 1, 'onsite', NULL, 'fulltime', 'permanent'),
				('Full-time contract', 'type', 1, 'remote', NULL, 'fulltime', 'contract'),
				('Part-time', 'type', 1, 'remote', NULL, 'parttime', 'permanent'),
				('Contract, no hours', 'type', 1, 'remote', NULL, NULL, 'contract'),
				('Permanent, no hours', 'type', 1, 'remote', NULL, NULL, 'permanent'),
				('Full-time, temporary', 'type', 1, 'remote', NULL, 'fulltime', 'temporary'),
				('New lead', 'wide', 1, NULL, 'lead', NULL, NULL),
				('Old lead', 'wide', 60, NULL, 'lead', NULL, NULL),
				('New senior', 'wide', 1, NULL, 'senior', NULL, NULL),
				('New entry', 'wide', 1, NULL, 'entry', NULL, NULL)
			) AS x (title, word, age, mode, level, hours, employment);
		`);
		process.env.SJS_POSTGRES_URL_HOST = urlFor(SCRATCH);
		process.env.SJS_POSTGRES_URL_DOCKER = urlFor(SCRATCH);
		process.env.SJS_DATABASE_URL = urlFor(SCRATCH);
		const { findJobs } = await import('../find-jobs.js');
		const { feedCriteriaFrom } = await import('../feed-query.js');
		find = async (
			search_term,
			settings,
			search_filters = {},
			mayLoosen = true,
			skipExisting = false
		) => {
			const criteria = feedCriteriaFrom({
				search_term,
				search_location: null,
				search_filters,
				max_jobs: null
			});
			const { hits, notes } = await findJobs(criteria, {
				profileId: 101,
				provider: 'jobicy',
				skipExisting,
				settings: { ...ANY, ...settings },
				mayLoosen
			});
			return { titles: hits.map((hit) => hit.title), notes };
		};
	}, 120_000);

	afterAll(async () => {
		await client?.end();
		await admin?.query(`DROP DATABASE IF EXISTS ${SCRATCH} WITH (FORCE)`);
		await admin?.end();
	});

	it('leaves out another level, by its field or a clear word in the title', async () => {
		const { titles, notes } = await find('level', { experience_levels: ['Senior', 'Lead'] });
		expect(titles.sort()).toEqual([
			'Developer',
			'Developer, lead',
			'Junior / Senior Developer',
			'Senior Developer',
			'Senior Living Cook'
		]);
		expect(notes).toEqual(['Left out 2 jobs that do not fit your Job Preferences.']);
	});

	it('does not take "senior living" for a level', async () => {
		const { titles } = await find('level', { experience_levels: ['Entry-level'] });
		expect(titles.sort()).toEqual([
			'Developer',
			'Junior / Senior Developer',
			'Junior Developer',
			'Senior Living Cook'
		]);
	});

	it('takes a job type by its hours or its contract, and one that says nothing', async () => {
		const types = async (...job_types: string[]) =>
			(await find('type', { job_types })).titles.sort();
		expect(await types('Contract')).toEqual([
			'Contract, no hours',
			'Full-time contract',
			'Full-time, temporary',
			'Says nothing'
		]);
		expect(await types('Part-time')).toEqual(['Part-time', 'Says nothing']);
		expect(await types('Full-time')).toEqual([
			'Full-time',
			'Full-time contract',
			'Full-time, temporary',
			'Permanent, no hours',
			'Says nothing'
		]);
		expect((await find('type', { work_location: ['Remote'] })).titles).not.toContain('Full-time');
	});

	it('finds open postings of its own site, and not what the profile has', async () => {
		await client.query(`
			INSERT INTO users (id, email) VALUES ('alex', 'alex@example.com');
			INSERT INTO profiles (id, user_id) VALUES (101, 'alex'), (102, 'alex');
			INSERT INTO jobs (id, title) VALUES (1, 'Mine'), (2, 'Of someone else');
			INSERT INTO job_importers (job_id, profile_id) VALUES (1, 101), (2, 102);
			INSERT INTO ats_postings (board_id, external_id, title, content_text, source_url, raw, job_id, closed_at)
			SELECT b.id, x.title, x.title, 'whose', 'https://example.com/' || md5(x.title), '{}', x.job, x.closed
			FROM (VALUES
				('jobicy', 'Open', NULL::int, NULL::timestamptz), ('jobicy', 'Closed', NULL, now()),
				('jobicy', 'Mine', 1, NULL), ('jobicy', 'Of someone else', 2, NULL),
				('himalayas', 'Elsewhere', NULL, NULL)
			) AS x (site, title, job, closed) JOIN ats_boards b ON b.provider = x.site
		`);
		const titles = async (skipExisting: boolean) =>
			(await find('whose', {}, {}, false, skipExisting)).titles.sort();
		expect(await titles(true)).toEqual(['Of someone else', 'Open']);
		expect(await titles(false)).toEqual(['Mine', 'Of someone else', 'Open']);
	});

	const LAST_WEEK_LEAD = { time_posted: 'week', experience_level: ['lead'] };

	it('looks further one step at a time, but never past the match settings', async () => {
		const { titles, notes } = await find(
			'wide',
			{ experience_levels: ['Senior', 'Lead'] },
			LAST_WEEK_LEAD
		);
		expect(titles).toEqual(['New lead', 'Old lead', 'New senior']);
		expect(notes[0]).toBe(
			'Only 1 job within the filters of this import, so it also searched without its date limit and level and found 2 more.'
		);
		expect(notes[1]).toBe('Left out 1 job that does not fit your Job Preferences.');
	});

	it('stays within its filters when it may not', async () => {
		expect(await find('wide', {}, LAST_WEEK_LEAD, false)).toEqual({
			titles: ['New lead'],
			notes: []
		});
	});
});
