/**
 * What a sweep closes on a site whose list shows only what is new, and that a
 * posting is asked about before it is imported.
 *
 * Needs a Postgres server it may create a database on; see scratch-db.ts.
 */
import { drizzle } from 'drizzle-orm/node-postgres';
import { migrate } from 'drizzle-orm/node-postgres/migrator';
import pg from 'pg';
import { afterAll, beforeAll, beforeEach, expect, it, vi } from 'vitest';
import { describeDb, MIGRATIONS, openScratch, urlFor } from '#lib/test-utils/scratch-db.ts';

vi.unmock('#lib/server/db/index.ts');
vi.unmock('#lib/tools/get-env.ts');

const SCRATCH = 'sjs_test_closed_by_asking';

describeDb('a site that lists only what is new', () => {
	let admin: pg.Client;
	let client: pg.Client;
	let sweep: typeof import('../sweep.js');
	let stillOpen: typeof import('../still-open.js');
	let fetchers: typeof import('../index.js').FETCHERS;
	let board: { id: number; provider: string; slug: string; consecutive_failures: number };

	beforeAll(async () => {
		admin = await openScratch(SCRATCH);
		client = new pg.Client({ connectionString: urlFor(SCRATCH) });
		await client.connect();
		await migrate(drizzle(client), { migrationsFolder: MIGRATIONS });
		process.env.SJS_POSTGRES_URL_HOST = urlFor(SCRATCH);
		process.env.SJS_POSTGRES_URL_DOCKER = urlFor(SCRATCH);
		process.env.SJS_DATABASE_URL = urlFor(SCRATCH);
		sweep = await import('../sweep.js');
		stillOpen = await import('../still-open.js');
		fetchers = (await import('../index.js')).FETCHERS;
		board = (
			await client.query(
				`SELECT id, provider, slug, consecutive_failures FROM ats_boards WHERE provider = 'himalayas'`
			)
		).rows[0];
	}, 120_000);

	afterAll(async () => {
		const { pool } = (await import('#lib/server/db/index.ts')) as { pool?: pg.Pool };
		await pool?.end?.();
		await client?.end();
		await admin?.query(`DROP DATABASE IF EXISTS ${SCRATCH} WITH (FORCE)`);
		await admin?.end();
	});

	beforeEach(async () => {
		vi.restoreAllMocks();
		await client.query('DELETE FROM ats_postings; DELETE FROM jobs;');
		await client.query(`
			INSERT INTO jobs (id, title, status) VALUES (1, 'Open', 'hiring'), (2, 'Closed', 'hiring');
			INSERT INTO ats_postings
				(board_id, external_id, title, content_text, source_url, published_at, last_seen_at, raw, job_id)
			SELECT ${board.id}, x.id, x.id, 'text', 'https://example.com/' || x.id,
				now() - interval '40 days', now() - interval '2 days',
				jsonb_build_object('expires_at', now() + x.expires), x.job
			FROM (VALUES
				('open', interval '9 days', 1),
				('closed', interval '9 days', 2),
				('nobody-has-it', interval '9 days', NULL),
				('expired', interval '-1 day', NULL)
			) AS x (id, expires, job);
		`);
		vi.spyOn(fetchers.himalayas, 'fetchBoard').mockResolvedValue({
			status: 'ok',
			postings: [],
			companyName: 'Himalayas',
			listsSince: new Date()
		});
	});

	const openIds = async () =>
		(
			await client.query(
				`SELECT external_id FROM ats_postings WHERE closed_at IS NULL ORDER BY external_id`
			)
		).rows.map((r) => r.external_id);
	const jobStatus = async () =>
		(await client.query('SELECT status FROM jobs ORDER BY id')).rows.map((r) => r.status);

	it('closes what the site says is closed and what expired, and nothing for being absent', async () => {
		const check = vi
			.spyOn(fetchers.himalayas, 'checkPostings')
			.mockResolvedValue({ open: ['open'], closed: ['closed'] });
		const outcome = await sweep.sweepBoard(board);

		expect(outcome).toEqual({ kind: 'ok', upserted: 0, closed: 2 });
		expect(await openIds()).toEqual(['nobody-has-it', 'open']);
		// Only the ones somebody has are asked about.
		expect([...check.mock.calls[0][0]].sort()).toEqual(['closed', 'open']);
		// 40 days old, but the site says it is open: not stale.
		expect(await jobStatus()).toEqual(['hiring', 'closed']);
	});

	it('leaves a job open while another site still lists it', async () => {
		await client.query(`
			INSERT INTO ats_postings (board_id, external_id, title, content_text, source_url, raw, job_id)
			SELECT id, 'original', 'Closed', 'text', 'https://example.com/original', '{}', 2
			FROM ats_boards WHERE provider = 'jobicy'
		`);
		vi.spyOn(fetchers.himalayas, 'checkPostings').mockResolvedValue({
			open: [],
			closed: ['open', 'closed']
		});
		await sweep.sweepBoard(board);
		expect(await openIds()).toEqual(['nobody-has-it', 'original']);
		expect(await jobStatus()).toEqual(['closed', 'hiring']);
	});

	it('closes only the expired one when the site does not answer', async () => {
		vi.spyOn(console, 'warn').mockImplementation(() => undefined);
		vi.spyOn(fetchers.himalayas, 'checkPostings').mockRejectedValue(new Error('timeout'));
		expect(await sweep.sweepBoard(board)).toMatchObject({ kind: 'ok', closed: 1 });
		expect(await openIds()).toEqual(['closed', 'nobody-has-it', 'open']);
	});

	it('stores the list when one posting has values the table refuses', async () => {
		const { parseHimalayas } = await import('../providers/himalayas.js');
		const job = (name: string, over = {}) => ({
			title: name,
			guid: `https://himalayas.app/companies/acme/jobs/${name}`,
			employmentType: 'Full Time',
			description: 'text',
			...over
		});
		const words = Array.from({ length: 200_000 }, (_, i) => `word${i}`).join(' ');
		vi.spyOn(fetchers.himalayas, 'checkPostings').mockResolvedValue({ open: [], closed: [] });
		vi.spyOn(fetchers.himalayas, 'fetchBoard').mockResolvedValue({
			status: 'ok',
			postings: parseHimalayas([
				job('good'),
				job('odd', {
					currency: 'Euros per year',
					salaryPeriod: 'annual',
					minSalary: 50_000,
					maxSalary: 9e12,
					description: words
				})
			]),
			companyName: 'Himalayas',
			listsSince: new Date()
		});
		expect(await sweep.sweepBoard(board)).toMatchObject({ kind: 'ok', upserted: 2 });
		expect(await openIds()).toEqual(expect.arrayContaining(['acme/jobs/good', 'acme/jobs/odd']));
	});

	it('refuses to import a posting the site has closed, and imports one it cannot tell about', async () => {
		vi.spyOn(console, 'warn').mockImplementation(() => undefined);
		const posting = (
			await client.query(`SELECT * FROM ats_postings WHERE external_id = 'nobody-has-it'`)
		).rows[0];
		const check = vi.spyOn(fetchers.himalayas, 'checkPostings');

		check.mockRejectedValueOnce(new Error('timeout'));
		await expect(stillOpen.assertStillOpen(posting)).resolves.toBeUndefined();

		check.mockResolvedValueOnce({ open: [], closed: ['nobody-has-it'] });
		await expect(stillOpen.assertStillOpen(posting)).rejects.toThrow(stillOpen.PostingClosedError);
		expect(await openIds()).not.toContain('nobody-has-it');
	});
});
