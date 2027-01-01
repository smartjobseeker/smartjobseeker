/**
 * An import knows its own job again, and does not write over someone else's;
 * and the copies stored before it did are folded into one. Against a real
 * database, through the app's own import code (`upsert-job.ts`,
 * `merge-copies.ts`). The unit tests pin the rule itself.
 *
 * Needs a Postgres server it may create a database on, read from
 * SJS_POSTGRES_URL_HOST, like `posting-removal-db.test.ts`. Skipped without one.
 */
import { drizzle } from 'drizzle-orm/node-postgres';
import { migrate } from 'drizzle-orm/node-postgres/migrator';
import { resolve } from 'node:path';
import pg from 'pg';
import { afterAll, beforeAll, beforeEach, expect, it, vi } from 'vitest';
import { describeDb, openScratch, urlFor } from '#lib/test-utils/scratch-db.ts';

// oss's test setup mocks the database and the environment for every test;
// this one runs against a real database, so it takes both back.
vi.unmock('#lib/server/db/index.ts');
vi.unmock('#lib/tools/get-env.ts');
// Importing a job queues a match for it; nothing here needs Redis.
vi.mock('#lib/server/queue/match-queue.ts', () => ({ enqueueMatchJob: async () => {} }));

const SCRATCH = 'sjs_test_same_posting';

let admin: pg.Client;
let client: pg.Client;
async function q<T = Record<string, unknown>>(text: string, values: unknown[] = []): Promise<T[]> {
	return (await client.query(text, values)).rows as T[];
}

const ALEX = 101;
const SAM = 102;
const words = (from: string, n = 60) =>
	Array.from({ length: n }, (_, i) => `${from}${i}`).join(' ');
const url = (jk: string, visit: string) =>
	`https://nl.indeed.com/viewjob?jk=${jk}&tk=${visit}&from=serp`;
const ACME = 'aaaaaaaaaaaaaaaa';
const GLOBEX = 'bbbbbbbbbbbbbbbb';

/** Makes job $1 one that a career-site feed brought in. */
const FEED_POSTING = `
	WITH board AS (INSERT INTO ats_boards (provider, slug, status)
		VALUES ('greenhouse', 'acme-' || $1::int, 'live') RETURNING id)
	INSERT INTO ats_postings (board_id, external_id, title, content_text, source_url, raw,
		published_at, first_seen_at, job_id)
	SELECT id, 'p1', 'Developer', 'A job.', 'https://example.com/p1', '{}', now(), now(), $1::int FROM board`;

/** What a search's run hands `upsertJob`: no poster, and no date, as Indeed shows none. */
function read(over: Record<string, unknown> = {}) {
	return {
		title: 'Full Stack Developer',
		job_description: words('acme'),
		company_description: null,
		company: 'Acme',
		job_poster: null,
		date_posted: null as Date | null,
		location: 'Utrecht',
		remote: null,
		experience_levels: null,
		job_type: null,
		salary_min: null,
		salary_max: null,
		salary_currency: null,
		salary_period: null,
		salary_duration_weeks: null,
		skills_required: ['Python'],
		skills_preferred: null,
		responsibilities: null,
		soft_skills: null,
		status: null,
		...over
	};
}

describeDb('an import and the jobs it brought in before', () => {
	let upsertJob: typeof import('#lib/server/jobs/upsert-job.ts').upsertJob;
	let merge: typeof import('#lib/server/jobs/merge-copies.ts');
	let board: number;

	const jobs = () =>
		q<{ id: number; company: string; source_url: string; job_description: string; day: string }>(
			`SELECT id, company, source_url, job_description, date_posted::text AS day FROM jobs ORDER BY id`
		);

	beforeAll(async () => {
		admin = await openScratch(SCRATCH);
		client = new pg.Client({ connectionString: urlFor(SCRATCH) });
		await client.connect();
		await migrate(drizzle(client), {
			migrationsFolder: resolve(import.meta.dirname, '../../../../../drizzle')
		});
		await q(`INSERT INTO users (id, email, is_approved) VALUES
			('alex', 'alex@example.com', true), ('sam', 'sam@example.com', true)`);
		await q(
			`INSERT INTO profiles (id, user_id, title) VALUES ($1, 'alex', 'Developer'), ($2, 'sam', 'Developer')`,
			[ALEX, SAM]
		);
		[{ id: board }] = await q<{ id: number }>(
			`INSERT INTO job_platforms (name, key, url, fetch_mode, status)
			 VALUES ('Indeed', 'indeed', 'https://www.indeed.com', 'browser', 'published') RETURNING id`
		);
		process.env.SJS_POSTGRES_URL_HOST = urlFor(SCRATCH);
		process.env.SJS_POSTGRES_URL_DOCKER = urlFor(SCRATCH);
		process.env.SJS_DATABASE_URL = urlFor(SCRATCH);
		({ upsertJob } = await import('#lib/server/jobs/upsert-job.ts'));
		merge = await import('#lib/server/jobs/merge-copies.ts');
	}, 120_000);

	afterAll(async () => {
		await client?.end();
		await admin?.query(`DROP DATABASE IF EXISTS ${SCRATCH} WITH (FORCE)`);
		await admin?.end();
	});

	beforeEach(async () => {
		await q(`DELETE FROM applications`);
		await q(`DELETE FROM jobs`);
	});

	const importJob = (over = {}, at = url(ACME, 'monday'), who = ALEX) =>
		upsertJob(read(over), at, board, undefined, who);
	const daysAgo = (id: number, days: number) =>
		q(`UPDATE jobs SET date_posted = current_date - $2::int WHERE id = $1`, [id, days]);

	it('stores a posting with more locations than the column holds, and knows it again', async () => {
		const location = Array.from({ length: 30 }, (_, i) => `CITY ${i}, UNITED STATES`).join(' / ');
		const long = read({ location, title: 'Developer '.repeat(40) });
		const first = await upsertJob(long, url(ACME, '1'), String(board), undefined, ALEX);
		const again = await upsertJob(long, url(ACME, '2'), String(board), undefined, ALEX);

		expect(again.id).toBe(first.id);
		const [job] = await q<{ office_location: string }>(`SELECT office_location FROM jobs`);
		expect(job.office_location).toMatch(/^CITY 0, .*UNITED STATES$/);
	});

	it('keeps the place of a hybrid job, and no place for a bare "Hybrid"', async () => {
		await importJob({ location: 'Berlin, Germany (Hybrid)', remote: null });
		const stored = () => q(`SELECT office_location, work_location FROM jobs`);
		expect(await stored()).toEqual([
			{ office_location: 'Berlin, Germany', work_location: ['hybrid'] }
		]);
		await q(`DELETE FROM jobs`);
		await importJob({ location: 'Hybrid', remote: null });
		expect(await stored()).toEqual([{ office_location: null, work_location: ['hybrid'] }]);
	});

	it('knows a posting again the next day, and keeps the day it was first read', async () => {
		const first = await importJob();
		await daysAgo(first.id!, 3);
		const [before] = await jobs();

		const again = await importJob({}, url(ACME, 'tuesday'));

		expect(again).toMatchObject({ id: first.id, created: false });
		expect(await jobs()).toEqual([before]);
	});

	it('knows it when the board gives another date every day', async () => {
		const first = await importJob({ date_posted: new Date('2026-10-01T00:00:00Z') });
		const again = await importJob({ date_posted: new Date('2026-10-02T00:00:00Z') });
		expect(again.id).toBe(first.id);
		expect((await jobs())[0].day).toBe('2026-10-01');
	});

	it("does not write one company's job over another's with the same title", async () => {
		const acme = await importJob();
		const globex = await importJob(
			{ company: 'Globex', job_description: words('globex') },
			url(GLOBEX, 'monday')
		);
		expect(globex.created).toBe(true);
		expect((await jobs()).map((j) => [j.id, j.company])).toEqual([
			[acme.id, 'Acme'],
			[globex.id, 'Globex']
		]);
	});

	it('knows a posting that names no company by its address, on any day', async () => {
		const at = 'https://jobs.example.com/jobs/3266';
		const first = await importJob({ company: null }, at);
		await daysAgo(first.id!, 1);

		const again = await importJob({ company: null }, `${at}/`);
		expect(again).toMatchObject({ id: first.id, created: false });
		// Retitled, so the title does not find it.
		const retitled = await importJob({ company: null, title: 'Developer, Full Stack' }, at);
		expect(retitled.id).toBe(first.id);

		const next = await importJob({ company: null }, 'https://jobs.example.com/jobs/3265');
		expect(next.created).toBe(true);
	});

	it('does not score it again for being worded a little differently', async () => {
		const { id } = await importJob();
		await q(`INSERT INTO job_matches (job_id, profile_id, score) VALUES ($1, $2, 80)`, [id, ALEX]);
		const flagged = async () =>
			(await q(`SELECT 1 FROM job_matches WHERE rescore_requested_at IS NOT NULL`)).length;

		await importJob({ job_description: words('acme', 58), skills_required: ['Python 3'] });
		expect(await flagged()).toBe(0);

		// A posting that did change is.
		await importJob({
			job_description: `${words('acme')} ${words('new')}`,
			skills_required: ['Go']
		});
		expect(await flagged()).toBe(1);
	});

	it('leaves the text alone once someone applied', async () => {
		const { id } = await importJob();
		await q(`INSERT INTO applications (job_id, profile_id) VALUES ($1, $2)`, [id, ALEX]);
		await importJob({ job_description: `${words('acme')} ${words('new')}` });
		expect((await jobs())[0].job_description).toBe(words('acme'));
	});

	it("does not reach into another account's job by its id", async () => {
		const theirs = await importJob();
		await daysAgo(theirs.id!, 3);
		const mine = await importJob({}, url(ACME, 'tuesday'), SAM);
		expect(mine.created).toBe(true);
	});

	it('gives a second account a row of its own, on the same day too', async () => {
		const theirs = await importJob({}, url(ACME, 'monday'), SAM);
		const [before] = await jobs();
		const mine = await importJob({ job_description: `${words('acme')} ${words('mine')}` });
		expect(mine.created).toBe(true);
		expect(mine.id).not.toBe(theirs.id);
		expect((await jobs())[0]).toEqual(before);
	});

	it('does not take over a job whose account is gone', async () => {
		const { id } = await importJob({}, url(ACME, 'monday'), SAM);
		await q(`DELETE FROM job_importers WHERE job_id = $1`, [id]);
		const [before] = await jobs();
		expect((await importJob()).created).toBe(true);
		expect((await jobs())[0]).toEqual(before);
	});

	it('leaves a job alone that another account only applied to', async () => {
		const { id } = await importJob({}, url(ACME, 'monday'), SAM);
		await q(`INSERT INTO applications (job_id, profile_id) VALUES ($1, $2)`, [id, SAM]);
		await q(`DELETE FROM job_importers WHERE job_id = $1`, [id]);
		expect((await importJob()).created).toBe(true);
	});

	it.each([
		['typed in by hand', `UPDATE jobs SET created_manually = true WHERE id = $1`],
		['from a career-site feed', FEED_POSTING]
	])('neither writes over nor folds a job %s', async (_, make) => {
		const { id } = await importJob();
		await q(make, [id]);
		const [before] = await jobs();

		const own = await importJob({ job_description: `${words('acme')} ${words('new')}` });

		expect(own.created).toBe(true);
		expect((await jobs())[0]).toEqual(before);
		expect(await merge.findCopies()).toEqual([]);
	});

	it('does not fold two copies when another account holds one of them too', async () => {
		await importJob();
		const { id } = await importJob({}, url(ACME, 'tuesday'), SAM);
		await q(`UPDATE job_importers SET profile_id = $2 WHERE job_id = $1`, [id, ALEX]);
		expect(await merge.findCopies()).toHaveLength(1);
		await q(`INSERT INTO applications (job_id, profile_id) VALUES ($1, $2)`, [id, SAM]);
		expect(await merge.findCopies()).toEqual([]);
	});

	it.each(['job_importers', 'applications'])(
		'leaves a job two accounts still share from before as it is (%s)',
		async (heldThrough) => {
			const { id } = await importJob();
			await q(`INSERT INTO ${heldThrough} (job_id, profile_id) VALUES ($1, $2)`, [id, SAM]);
			const [before] = await jobs();
			const again = await importJob(
				{ title: 'Full Stack Developer', job_description: `${words('acme')} ${words('new')}` },
				url(ACME, 'tuesday')
			);
			expect(again).toMatchObject({ id, created: false });
			expect(await jobs()).toEqual([before]);
		}
	);

	it('gives a job only this profile holds the address of its repost', async () => {
		const { id } = await importJob();
		await importJob({}, url(GLOBEX, 'monday'));
		expect(await jobs()).toMatchObject([{ id, source_url: url(GLOBEX, 'monday') }]);
	});

	it('knows a posting put up twice by its page, and by both numbers from then on', async () => {
		const at = (number: number) => `https://board.example.com/jobs/${number}`;
		const page = (own: string) => `<main>${words('page', 1000)} ${own}</main>`;
		const summary = (own: string) => `${words('page', 20)} ${words(own, 40)}`;
		const first = await importJob(
			{ job_description: summary('one'), source_html_stripped: page('posted monday') },
			at(1255605)
		);
		const again = await importJob(
			{ job_description: summary('two'), source_html_stripped: page('posted tuesday') },
			at(1255587)
		);
		expect(again.id).toBe(first.id);
		// The same words as the first time, so there is nothing to score again.
		expect(again.changes).toBeUndefined();
		const stored = () => q(`SELECT source_url, other_posting_keys, job_description FROM jobs`);
		const known = {
			source_url: at(1255605),
			other_posting_keys: ['board.example.com/1255587'],
			job_description: summary('one')
		};
		expect(await stored()).toEqual([known]);
		await importJob({ job_description: summary('two') }, at(1255587));
		await importJob({ job_description: summary('one') }, at(1255605));
		expect(await stored()).toMatchObject([
			{ source_url: known.source_url, other_posting_keys: known.other_posting_keys }
		]);

		// Another one under that title has a page of its own.
		const other = `<main>${words('page', 1000)} ${words('law', 60)}</main>`;
		const third = await importJob(
			{ job_description: summary('three'), source_html_stripped: other },
			at(1255213)
		);
		expect(third.created).toBe(true);
	});

	it('remembers the number its list links to it by, beside the one in its address', async () => {
		const at = 'https://board.example.com/jobs/1255605';
		const importListed = (listedAs: string | null) =>
			upsertJob(read(), at, board, undefined, ALEX, listedAs);
		const keys = async () =>
			(await q<{ other_posting_keys: string[] }>(`SELECT other_posting_keys FROM jobs`)).map(
				(job) => job.other_posting_keys
			);

		await importListed('board.example.com/900100');
		expect(await keys()).toEqual([['board.example.com/900100']]);
		// Read again: it stays, one it did not have yet comes with it, and its own is no other.
		await importListed(null);
		await importListed('board.example.com/900200');
		await importListed('board.example.com/1255605');
		expect(await keys()).toEqual([['board.example.com/900100', 'board.example.com/900200']]);
	});

	it('does not take another posting for this one because the list links to both alike', async () => {
		const listed = 'board.example.com/900100';
		await upsertJob(read(), url(ACME, 'monday'), board, undefined, ALEX, listed);
		const other = read({ company: 'Globex', job_description: words('globex') });
		const second = await upsertJob(other, url(GLOBEX, 'monday'), board, undefined, ALEX, listed);
		expect(second.created).toBe(true);
	});

	it('folds two stored copies of such a posting, and keeps both numbers', async () => {
		for (const [number, own] of [
			[1255605, 'one'],
			[1255587, 'two']
		]) {
			await q(
				`WITH job AS (
					INSERT INTO jobs (title, company, job_poster, job_description, source_html_stripped,
						source_url, job_platform_id, status, scrape_count)
					VALUES ('Consultant', 'Acme', 'Indeed', $1, $2, $3, $4, 'hiring', 1) RETURNING id
				) INSERT INTO job_importers (job_id, profile_id) SELECT id, $5 FROM job`,
				[
					`${words('page', 20)} ${words(String(own), 40)}`,
					`<main>${words('page', 1000)}</main>`,
					`https://board.example.com/jobs/${number}`,
					board,
					ALEX
				]
			);
		}
		const groups = await merge.findCopies();
		expect(groups).toHaveLength(1);
		await merge.mergeCopies(groups[0]);
		expect(await q(`SELECT source_url, other_posting_keys FROM jobs`)).toEqual([
			{
				source_url: 'https://board.example.com/jobs/1255605',
				other_posting_keys: ['board.example.com/1255587']
			}
		]);
	});

	/** The row as stored, all columns. */
	const row = async (id: number) =>
		(
			await q<Record<string, unknown>>(
				`SELECT *, closes_on::text AS closes_on FROM jobs WHERE id = $1`,
				[id]
			)
		)[0];
	const FULL = {
		salary_min: 60000,
		salary_max: 80000,
		salary_currency: 'EUR',
		salary_period: 'year',
		closes_on: '2026-12-31',
		job_type: 'permanent',
		experience_levels: ['senior'],
		remote: 'hybrid'
	};
	const FACTS = [
		'salary_min',
		'salary_max',
		'salary_currency',
		'salary_period',
		'closes_on',
		'job_types',
		'experience_levels',
		'work_location'
	];

	it('keeps what an earlier read said when the next one misses it', async () => {
		const { id } = await importJob(FULL);
		const before = await row(id!);
		for (const fact of FACTS) expect(before[fact], fact).not.toBeNull();
		await importJob({}, url(ACME, 'tuesday'));
		const after = await row(id!);
		for (const fact of FACTS) expect(after[fact], fact).toEqual(before[fact]);

		// One that does say it is newer.
		await importJob({ ...FULL, salary_max: 90000, closes_on: '2027-01-15' });
		expect(await row(id!)).toMatchObject({ salary_max: 90000, closes_on: '2027-01-15' });
	});

	it('takes pay over whole, never an amount in the currency of the one before', async () => {
		const { id } = await importJob(FULL);
		await importJob({ salary_min: 500, salary_period: 'day' });
		expect(await row(id!)).toMatchObject({
			salary_min: 500,
			salary_max: null,
			salary_currency: null,
			salary_period: 'day'
		});
	});

	it('leaves a job applied to as it was, gaps aside, and still notes that it closed', async () => {
		const { id } = await importJob({ ...FULL, closes_on: null });
		await q(`INSERT INTO applications (job_id, profile_id) VALUES ($1, $2)`, [id, ALEX]);
		const before = await row(id!);
		await importJob(
			{
				...FULL,
				title: 'Senior Full Stack Developer',
				company: 'Acme Holding',
				location: 'Den Haag',
				salary_max: 90000,
				closes_on: '2027-01-15',
				status: 'closed'
			},
			url(ACME, 'tuesday')
		);
		// Under a new id as well: a repost of it.
		await importJob({ ...FULL, status: 'closed' }, url(GLOBEX, 'monday'));
		const after = await row(id!);
		for (const same of [
			'title',
			'company',
			'office_location',
			'region',
			'source_url',
			'salary_max',
			'job_description'
		]) {
			expect(after[same], same).toEqual(before[same]);
		}
		expect(after).toMatchObject({ closes_on: '2027-01-15', status: 'closed' });
		expect(await jobs()).toHaveLength(1);
	});

	it.each([
		['a page read before it had loaded', 'Loading the job'],
		['nothing at all', null],
		['the same posting summed up', words('summary', 20)]
	])('keeps a full text and its skills over %s', async (_, job_description) => {
		const { id } = await importJob();
		await importJob({ job_description, skills_required: ['Loading'] });
		expect(await row(id!)).toMatchObject({
			job_description: words('acme'),
			skills_required: ['Python']
		});
	});

	it('takes the full text once the page did load', async () => {
		const { id } = await importJob({ job_description: 'Loading the job', skills_required: null });
		await importJob();
		expect(await row(id!)).toMatchObject({
			job_description: words('acme'),
			skills_required: ['Python']
		});
	});

	it('changes no stored job when nobody is named for the import', async () => {
		const { id } = await importJob();
		const before = await row(id!);
		const nobodys = await upsertJob(
			read({ job_description: `${words('acme')} ${words('new')}` }),
			url(ACME, 'monday'),
			board
		);
		expect(nobodys.id).not.toBe(id);
		expect(await row(id!)).toEqual(before);
	});

	it('does not take the word of another board for an id', async () => {
		const [{ id: otherBoard }] = await q<{ id: number }>(
			`INSERT INTO job_platforms (name, key, url, fetch_mode, status)
			 VALUES ('Example Board', 'example', 'https://board.example.com', 'browser', 'published') RETURNING id`
		);
		try {
			// Once found by its id, and once as posted the same day by the same poster.
			const { id } = await importJob({ job_poster: 'Acme' });
			const before = await row(id!);
			for (const job_poster of [null, 'Acme']) {
				const listed = await upsertJob(
					read({ job_poster, job_description: words('elsewhere') }),
					url(ACME, 'linked'),
					otherBoard,
					undefined,
					ALEX
				);
				expect(listed.id).not.toBe(id);
				// Or the next one finds this row and never gets to the other.
				await q(`DELETE FROM jobs WHERE id = $1`, [listed.id]);
			}
			expect(await row(id!)).toEqual(before);

			// The same posting there is the same job, which keeps its own address.
			const same = await upsertJob(
				read({ job_poster: 'Acme' }),
				url(GLOBEX, 'linked'),
				otherBoard,
				undefined,
				ALEX
			);
			expect(same.id).toBe(id);
			expect((await row(id!)).source_url).toBe(before.source_url);
		} finally {
			await q(`DELETE FROM jobs`);
			await q(`DELETE FROM job_platforms WHERE id = $1`, [otherBoard]);
		}
	});

	it('knows a job this profile applied to without importing it', async () => {
		const { id } = await importJob();
		await q(`DELETE FROM job_importers WHERE job_id = $1`, [id]);
		await q(`INSERT INTO applications (job_id, profile_id) VALUES ($1, $2)`, [id, ALEX]);
		await daysAgo(id!, 3);
		expect(await importJob({}, url(ACME, 'tuesday'))).toMatchObject({ id, created: false });
		expect(await q(`SELECT profile_id FROM job_importers WHERE job_id = $1`, [id])).toEqual([
			{ profile_id: ALEX }
		]);
	});

	it('notes who came across a job two accounts share', async () => {
		const { id } = await importJob();
		await q(`INSERT INTO applications (job_id, profile_id) VALUES ($1, $2)`, [id, SAM]);
		await importJob({}, url(ACME, 'tuesday'), SAM);
		expect(
			await q(`SELECT profile_id FROM job_importers WHERE job_id = $1 ORDER BY 1`, [id])
		).toEqual([{ profile_id: ALEX }, { profile_id: SAM }]);
	});

	it('folds a full copy into the stub that stays, with what the newest read said', async () => {
		const { id } = await importJob({ job_description: 'Loading', skills_required: null });
		await q(`INSERT INTO job_matches (job_id, profile_id, score) VALUES ($1, $2, 10)`, [id, ALEX]);
		// As the old import left it: a row of its own the next day.
		const [{ id: full }] = await q<{ id: number }>(
			`INSERT INTO jobs (title, company, job_poster, office_location, job_description, date_posted,
				source_url, job_platform_id, status, skills_required, salary_max, salary_currency, last_scraped)
			 VALUES ('Full Stack Developer', 'Acme', 'Indeed', 'Utrecht', $1, '2026-12-02', $2, $3, 'closed',
				'["Python"]', 80000, 'EUR', now() + interval '1 day') RETURNING id`,
			[words('acme'), url(ACME, 'tuesday'), board]
		);
		await q(`INSERT INTO job_importers (job_id, profile_id) VALUES ($1, $2)`, [full, ALEX]);

		for (const group of await merge.findCopies()) await merge.mergeCopies(group);

		expect(await jobs()).toHaveLength(1);
		expect(await row(id!)).toMatchObject({
			job_description: words('acme'),
			skills_required: ['Python'],
			salary_max: 80000,
			salary_currency: 'EUR',
			status: 'closed'
		});
		expect(
			await q(`SELECT 1 FROM job_matches WHERE job_id = $1 AND rescore_requested_at IS NOT NULL`, [
				id
			])
		).toHaveLength(1);
	});

	it('folds stored copies into the one applied to, with everything they carried', async () => {
		// As the old import left them: a row a day, one of them Globex's job
		// written over Acme's row.
		const store = async (
			day: string,
			company: string,
			at: string,
			text = company.toLowerCase()
		) => {
			const [{ id }] = await q<{ id: number }>(
				`INSERT INTO jobs (title, company, job_poster, office_location, job_description, date_posted,
					source_url, job_platform_id, status, scrape_count)
				 VALUES ('Full Stack Developer', $1, 'Indeed', 'Utrecht', $2, $3, $4, $5, 'hiring', 1) RETURNING id`,
				[company, words(text), day, at, board]
			);
			await q(`INSERT INTO job_importers (job_id, profile_id, date_created) VALUES ($1, $2, $3)`, [
				id,
				ALEX,
				day
			]);
			return id;
		};
		const first = await store('2026-12-01', 'Acme', url(ACME, '1'));
		const overwritten = await store('2026-12-02', 'Globex', url(ACME, '2'));
		const applied = await store('2026-12-03', 'Acme', url(ACME, '3'));
		const last = await store('2026-12-04', 'Acme', url(ACME, '4'));
		await q(`INSERT INTO applications (job_id, profile_id) VALUES ($1, $2)`, [applied, ALEX]);
		await q(`INSERT INTO job_statuses (job_id, profile_id, status) VALUES ($1, $2, 'saved')`, [
			last,
			ALEX
		]);
		await q(
			`INSERT INTO job_matches (job_id, profile_id, score) VALUES ($1, $4, 70), ($2, $4, 75), ($3, $4, 90)`,
			[first, applied, last, ALEX]
		);
		await q(`INSERT INTO job_match_history (job_id, profile_id, score) VALUES ($1, $2, 70)`, [
			first,
			ALEX
		]);

		const groups = await merge.findCopies();
		expect(groups.map((g) => [g.keep.id, g.drop.map((c) => c.id)])).toEqual([
			[applied, [first, last]]
		]);
		for (const group of groups) await merge.mergeCopies(group);

		expect((await jobs()).map((j) => [j.id, j.day])).toEqual([
			[overwritten, '2026-12-02'],
			[applied, '2026-12-01']
		]);
		expect(await q(`SELECT job_id FROM applications`)).toEqual([{ job_id: applied }]);
		expect(await q(`SELECT job_id, status FROM job_statuses`)).toEqual([
			{ job_id: applied, status: 'saved' }
		]);
		expect(await q(`SELECT job_id, score FROM job_matches`)).toEqual([
			{ job_id: applied, score: 75 }
		]);
		expect(await q(`SELECT job_id FROM job_match_history`)).toEqual([{ job_id: applied }]);
		expect(
			await q(`SELECT date_created::date::text AS found FROM job_importers WHERE job_id = $1`, [
				applied
			])
		).toEqual([{ found: '2026-12-01' }]);
		expect(await merge.findCopies()).toEqual([]);
	});
});

/**
 * On some job boards anyone can place a posting, so a copy of somebody else's
 * job must not put its text in front of the people who hold that one (SEC-100).
 */
describeDb('a feed posting and the jobs that are there', () => {
	let upsertJob: typeof import('#lib/server/jobs/upsert-job.ts').upsertJob;
	let feed: number;

	beforeAll(async () => {
		admin = await openScratch(SCRATCH);
		client = new pg.Client({ connectionString: urlFor(SCRATCH) });
		await client.connect();
		await migrate(drizzle(client), {
			migrationsFolder: resolve(import.meta.dirname, '../../../../../drizzle')
		});
		[{ id: feed }] = await q<{ id: number }>(
			`INSERT INTO job_platforms (name, key, url, fetch_mode, status)
			 VALUES ('Example Board', 'example-board', 'https://example.com', 'feed', 'published') RETURNING id`
		);
		await q(`INSERT INTO users (id, email, is_approved) VALUES ('alex', 'alex@example.com', true)`);
		await q(`INSERT INTO profiles (id, user_id, title) VALUES ($1, 'alex', 'Developer')`, [ALEX]);
		// The app's pool is open already, on the database this one replaced.
		({ upsertJob } = await import('#lib/server/jobs/upsert-job.ts'));
	}, 120_000);

	afterAll(async () => {
		await client?.end();
		await admin?.query(`DROP DATABASE IF EXISTS ${SCRATCH} WITH (FORCE)`);
		await admin?.end();
	});

	const take = (text: string, job: number | null = null) =>
		upsertJob(
			read({ job_description: text, job_poster: 'Acme', date_posted: new Date('2026-12-01') }),
			'https://example.com/p1',
			feed,
			job,
			ALEX
		);

	it('joins only the job its own posting points at', async () => {
		// The same job as this person's browser read it, which no feed points at.
		const [browser] = await q<{ id: number }>(
			`INSERT INTO jobs (title, job_poster, company, office_location, date_posted, job_description)
			 VALUES ('Full Stack Developer', 'Acme', 'Acme', 'Utrecht', '2026-12-01', $1) RETURNING id`,
			[words('acme')]
		);
		await q(`INSERT INTO job_importers (job_id, profile_id) VALUES ($1, $2)`, [browser.id, ALEX]);
		const first = await take(words('acme'));
		expect(first).toMatchObject({ created: true });
		expect(first.id).not.toBe(browser.id);
		await q(FEED_POSTING, [first.id]);
		await q(`UPDATE ats_postings SET id = 50`);
		const { jobOfPosting } = await import('#lib/server/feed/postings.ts');
		expect([await jobOfPosting(50), await jobOfPosting(51)]).toEqual([first.id, null]);

		// A copy, down to the address, which on some boards is what its poster wrote.
		const copy = await take(`${words('acme')} apply elsewhere`);
		expect(copy).toMatchObject({ created: true });
		expect([first.id, browser.id]).not.toContain(copy.id);

		expect(await take(words('acme'), first.id)).toMatchObject({ id: first.id, created: false });
		expect(await q(`SELECT job_description FROM jobs WHERE id = $1`, [first.id])).toEqual([
			{ job_description: words('acme') }
		]);
	});
});
