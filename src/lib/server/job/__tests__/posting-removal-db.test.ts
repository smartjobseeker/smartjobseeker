/**
 * Taking a person out of postings and keeping them out, against a real
 * database: a scratch database built from the migrations, the app's own
 * import code, and the pass that cleans what is stored.
 *
 * The rule (oss `jobs/person-removal.ts`): someone named in a posting who asks
 * to be removed goes on a short list. Their name, address and number are taken
 * out of what is stored, and out of every posting that comes in afterwards.
 * The unit tests pin what counts as a match. This runs the halves against
 * each other, because the failures worth catching are the ones no half sees
 * alone:
 *
 * - a pass that cleans a row in a way the next import no longer recognises,
 *   so the posting comes back as a second job with the name in it;
 * - a spelling the matcher removes and the expression Postgres narrows a
 *   table down with does not let through, so the row is never looked at.
 *
 * Needs a Postgres server it may create a database on, read from
 * SJS_POSTGRES_URL_HOST, like `job-access-db.test.ts`:
 *
 *   SJS_POSTGRES_URL_HOST=postgres://postgres:postgres@localhost:5432/smartjobseeker \
 *     npx vitest run src/lib/server/job/__tests__/posting-removal-db.test.ts
 *
 * Skipped without one.
 */
import { drizzle } from 'drizzle-orm/node-postgres';
import { migrate } from 'drizzle-orm/node-postgres/migrator';
import { resolve } from 'node:path';
import pg from 'pg';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';

// oss's test setup mocks the database and the environment for every test;
// this one runs against a real database, so it takes both back.
vi.unmock('#lib/server/db/index.ts');
vi.unmock('#lib/tools/get-env.ts');
import { SPELLING_LIST, SPELLINGS } from '#lib/server/jobs/__tests__/removal-spellings.ts';
import { buildRemover } from '#lib/server/jobs/person-removal.ts';

const SCRATCH = 'sjs_test_posting_removal';
const baseUrl = process.env.SJS_POSTGRES_URL_HOST;
const urlFor = (database: string) => {
	const u = new URL(baseUrl!);
	u.pathname = `/${database}`;
	return u.toString();
};

// Importing a job queues a match for it; nothing here needs Redis.
vi.mock('#lib/server/queue/match-queue.ts', () => ({
	enqueueMatchJob: async () => {}
}));

let admin: pg.Client;
let client: pg.Client;

async function q<T = Record<string, unknown>>(text: string, values: unknown[] = []): Promise<T[]> {
	return (await client.query(text, values)).rows as T[];
}

/** The person who asks to be removed, and how the postings spell them. Invented. */
const NAME = 'Dana Reyes';
const EMAIL = 'dana.reyes@acme.io';
const DESCRIPTION = `We build with Python.\n\nQuestions? Contact ${NAME} (${EMAIL}) or call +44 7700 900 123.`;
const MARK = '[removed]';
const CLEANED = `We build with Python.\n\nQuestions? Contact ${MARK} (${MARK}) or call ${MARK}.`;

const ALEX = 101;
let boardId: number;
let atsBoardId: number;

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

/** What a search's run hands `upsertJob`. */
function posting(
	title: string,
	poster: string | null,
	description = DESCRIPTION,
	company = 'Acme Corp'
) {
	return {
		title,
		job_description: description,
		company_description: null,
		company,
		job_poster: poster,
		date_posted: new Date('2026-12-01T00:00:00Z'),
		location: 'Lisbon, Portugal',
		remote: null,
		experience_levels: null,
		job_type: 'Full-time',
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
		source_html_stripped: description
	};
}

/** Whether the person of the walk-through is anywhere in a row. */
const namesThem = (row: unknown) => {
	const text = JSON.stringify(row);
	return text.includes(NAME) || text.includes(EMAIL) || text.includes('900 123');
};

describeDb('a person taken out of postings stays out', () => {
	let upsertJob: typeof import('#lib/server/jobs/upsert-job.ts').upsertJob;
	let list: typeof import('#lib/server/jobs/posting-removals.ts');
	let pass: typeof import('#lib/server/jobs/apply-removals.ts');
	let capture: typeof import('#lib/server/jobs/listed-people.ts');

	/** A posting a search read, with the person as its poster and in its text. */
	let job: number;
	/** A posting a search read that names them only in its location. */
	let elsewhere: number;
	const inTheirOffice = () => ({
		...posting('Office Manager', null, 'A job.'),
		location: `Office of ${NAME}, Lisbon`
	});
	/** A posting someone typed in themselves, naming the same person. */
	let typedIn: number;
	let feedPosting: number;
	let searchTask: number;
	/** Stored AI calls: a reading of the posting, one from before calls were labelled, and two letters. */
	let reading: number;
	let oldReading: number;
	let letter: number;
	let oldLetter: number;

	const jobRow = async (id: number) =>
		(
			await q<Record<string, string | null>>(
				`SELECT title, company, job_poster, job_description, source_html_stripped, office_location,
					description_compact, description_compact_hash, rescrape_message, responsibilities
				 FROM jobs WHERE id = $1`,
				[id]
			)
		)[0];

	beforeAll(async () => {
		admin = new pg.Client({ connectionString: urlFor('postgres') });
		await admin.connect();
		await admin.query(`DROP DATABASE IF EXISTS ${SCRATCH} WITH (FORCE)`);
		await admin.query(`CREATE DATABASE ${SCRATCH}`);
		client = new pg.Client({ connectionString: urlFor(SCRATCH) });
		await client.connect();
		await migrate(drizzle(client), {
			migrationsFolder: resolve(import.meta.dirname, '../../../../../drizzle')
		});

		await q(`INSERT INTO users (id, email, is_approved) VALUES ('alex', 'alex@example.com', true)`);
		await q(`INSERT INTO profiles (id, user_id, title) VALUES ($1, 'alex', 'Backend Developer')`, [
			ALEX
		]);
		[{ id: boardId }] = await q<{ id: number }>(
			`INSERT INTO job_platforms (name, key, url, fetch_mode, status)
			 VALUES ('Example Board', 'example-board', 'https://board.example.com', 'browser', 'published')
			 RETURNING id`
		);
		[{ id: atsBoardId }] = await q<{ id: number }>(
			`INSERT INTO ats_boards (provider, slug, status) VALUES ('greenhouse', 'acme', 'live') RETURNING id`
		);

		// The app's db module reads these when it is first imported.
		process.env.SJS_POSTGRES_URL_HOST = urlFor(SCRATCH);
		process.env.SJS_POSTGRES_URL_DOCKER = urlFor(SCRATCH);
		process.env.SJS_DATABASE_URL = urlFor(SCRATCH);
		({ upsertJob } = await import('#lib/server/jobs/upsert-job.ts'));
		list = await import('#lib/server/jobs/posting-removals.ts');
		pass = await import('#lib/server/jobs/apply-removals.ts');
		capture = await import('#lib/server/jobs/listed-people.ts');

		// Before the request: the posting is imported as it stands, and its
		// copies are made.
		job = (
			await upsertJob(
				posting('Backend Developer', `${NAME} (Lead Recruiter)`),
				'https://board.example.com/1',
				boardId,
				null,
				ALEX
			)
		).id!;
		await q(
			`UPDATE jobs SET description_compact = $2, description_compact_hash = 'abc',
				rescrape_message = $3, responsibilities = $4 WHERE id = $1`,
			[
				job,
				`Python role. Contact: ${NAME}.`,
				`• Posted by: ${NAME} (Lead Recruiter)`,
				JSON.stringify(['Build services', `Report to ${NAME}`])
			]
		);
		// A second posting that names them nowhere but in its location.
		elsewhere = (
			await upsertJob(inTheirOffice(), 'https://board.example.com/5', boardId, null, ALEX)
		).id!;
		[{ id: typedIn }] = await q<{ id: number }>(
			`INSERT INTO jobs (title, company, job_poster, job_description, created_manually, status)
			 VALUES ('Data Engineer', 'Globex', $1, $2, true, 'hiring') RETURNING id`,
			[NAME, DESCRIPTION]
		);
		[{ id: feedPosting }] = await q<{ id: number }>(
			`INSERT INTO ats_postings (board_id, external_id, title, company_name, content_text, source_url, raw,
				published_at, first_seen_at, department, location_text, locations)
			 VALUES ($1, 'p1', $2, 'Acme Corp', $3, 'https://example.com/p1', $4, now(), now(), $5, $6, $7)
			 RETURNING id`,
			[
				atsBoardId,
				`Python Engineer, team of ${NAME}`,
				DESCRIPTION,
				JSON.stringify({ hiring_manager: { name: NAME }, office: 'Lisbon' }),
				`Team ${NAME}`,
				`Office of ${NAME}, Lisbon`,
				JSON.stringify([{ text: `Office of ${NAME}, Lisbon`, city: 'Lisbon', country_code: 'PT' }])
			]
		);
		// The results page a search read last, and what was read out of it.
		[{ id: searchTask }] = await q<{ id: number }>(
			`INSERT INTO search_tasks (profile_id, stripped_html, extracted_jobs_json)
			 VALUES ($1, $2, $3) RETURNING id`,
			[
				ALEX,
				`<li data-xxx="3">Backend Developer<br>Posted by <b>Dana</b>&nbsp;Reyes</li>`,
				JSON.stringify([
					{ clickableId: 3, title: 'Backend Developer', company: `Posted by\n${NAME}` }
				])
			]
		);
		await q(
			`INSERT INTO job_matches (job_id, profile_id, match_summary, reasoning, strengths, score_factors)
			 VALUES ($1, $2, $3, 'Python fits.', $4, $5)`,
			[
				job,
				ALEX,
				`Good fit. ${NAME} is the contact.`,
				JSON.stringify([`Reach ${NAME} early`]),
				JSON.stringify({ note: `Posted by ${NAME}` })
			]
		);
		await q(
			`INSERT INTO job_match_history (job_id, profile_id, match_summary) VALUES ($1, $2, $3)`,
			[job, ALEX, `Earlier: ${NAME} is the contact.`]
		);
		// The answer is JSON, as a model writes it: the name at the start of a
		// line stands straight after the `n` of the line break.
		const answer = JSON.stringify({
			title: 'Backend Developer',
			job_poster: NAME,
			description: `Questions?\n${NAME}\n${EMAIL}`
		});
		[{ id: reading }] = await q<{ id: number }>(
			`INSERT INTO ai_chats (profile_id, system_prompt, user_prompt, prompt_key, full_prompt, response, context)
			 VALUES ($1, 'template', 'template', 'extract_job_data', $2, $3, $4) RETURNING id`,
			[ALEX, `Read this page: ${DESCRIPTION}`, answer, JSON.stringify({ html: DESCRIPTION })]
		);
		[{ id: oldReading }] = await q<{ id: number }>(
			`INSERT INTO ai_chats (profile_id, system_prompt, user_prompt, response)
			 VALUES ($1, 'You are a job vacancy data extraction specialist. Extract structured information.',
				'template', $2) RETURNING id`,
			[ALEX, answer]
		);
		[{ id: letter }] = await q<{ id: number }>(
			`INSERT INTO ai_chats (profile_id, system_prompt, user_prompt, prompt_key, response)
			 VALUES ($1, 'template', 'template', 'write_cover_letter', $2) RETURNING id`,
			[ALEX, `Dear ${NAME}, I would like to apply.`]
		);
		[{ id: oldLetter }] = await q<{ id: number }>(
			`INSERT INTO ai_chats (profile_id, system_prompt, user_prompt, response)
			 VALUES ($1, 'You are an expert career coach writing a cover letter for a Software Engineer.',
				'template', $2) RETURNING id`,
			[ALEX, `Dear ${NAME}, I would like to apply.`]
		);
		await q(
			`INSERT INTO content_embeddings (profile_id, unit_type, unit_id, sub_id, content_hash, embedding, model)
			 VALUES ($1, 'job_query', $2, 0, 'h', '[0.1]', 'm'), ($1, 'job_line', $2, 1, 'h', '[0.2]', 'm'),
				($1, 'job_query', $3, 0, 'h', '[0.3]', 'm')`,
			[ALEX, job, typedIn]
		);

		// Two feed postings per spelling: one with it in the text only, one with
		// it in the board's record only, so each column has to be found by itself.
		for (const [i, spelling] of SPELLINGS.entries()) {
			await q(
				`INSERT INTO ats_postings (board_id, external_id, title, content_text, source_url, raw,
					published_at, first_seen_at)
				 VALUES ($1, $2, 'Engineer', $3, 'https://example.com/s', '{}', now(), now()),
					($1, $4, 'Engineer', 'A job.', 'https://example.com/s', $5, now(), now())`,
				[
					atsBoardId,
					`spelling-text-${i}`,
					spelling,
					`spelling-record-${i}`,
					JSON.stringify({ body: `Intro.\n${spelling}` })
				]
			);
		}
	}, 120_000);

	afterAll(async () => {
		await client?.end();
		await admin?.query(`DROP DATABASE IF EXISTS ${SCRATCH} WITH (FORCE)`);
		await admin?.end();
	});

	it('has nothing to do while the list is empty', async () => {
		expect(await pass.removalPassDue()).toBe(false);
		expect(await pass.applyRemovals()).toMatchObject({ jobs: 0, feedPostings: 0, copies: 0 });
		expect(namesThem(await jobRow(job))).toBe(true);
		expect(await capture.withoutListedPeopleIn(`<b>Dana</b>&nbsp;Reyes`)).toBe(
			`<b>Dana</b>&nbsp;Reyes`
		);
	});

	// For the admin page: one person's details are in a handful of postings,
	// so the number says whether an entry is what it was meant to be.
	it('says how many imported postings an entry is in, before it is added', async () => {
		// It reads the short fields only, so the posting that names them in its
		// location is not counted: the number is a floor.
		expect(await pass.previewRemoval({ names: [NAME] })).toEqual({
			postings: 1,
			of: 2,
			sample: [{ id: job, title: 'Backend Developer', company: 'Acme Corp' }]
		});
		expect(await pass.previewRemoval({ phones: ['07700 900123'] })).toMatchObject({ postings: 1 });
		expect(await pass.previewRemoval({ names: ['Jonas Weber'] })).toMatchObject({
			postings: 0,
			of: 2,
			sample: []
		});
		expect(namesThem(await jobRow(job))).toBe(true);
	});

	it('says what a pass would change, without changing it', async () => {
		for (const [i, entry] of SPELLING_LIST.entries()) {
			const added = await list.addRemoval(entry, { adminUserId: 'alex', note: `ticket ${i + 12}` });
			expect(added).toMatchObject({ names: entry.names, last_applied_at: null });
		}
		expect(await pass.removalPassDue()).toBe(true);

		const would = await pass.applyRemovals({ dryRun: true });

		expect(would).toMatchObject({
			jobs: 2,
			feedPostings: 1 + 2 * SPELLINGS.length,
			// The match and its history, the results page, and two readings.
			copies: 5,
			vectors: 2,
			leftInUsersTexts: 2,
			sample: [
				{ id: job, title: 'Backend Developer', company: 'Acme Corp' },
				{ id: elsewhere, title: 'Office Manager', company: 'Acme Corp' }
			]
		});
		expect(namesThem(await jobRow(job))).toBe(true);
		expect(await pass.removalPassDue()).toBe(true);
	});

	it('takes them out of the posting and everything that hangs on it', async () => {
		const done = await pass.applyRemovals();
		expect(done).toMatchObject({ jobs: 2, copies: 5, vectors: 2 });

		const row = await jobRow(job);
		expect(namesThem(row)).toBe(false);
		// The poster is what an import stores for a posting without one: the
		// site's own name.
		expect(row.job_poster).toBe('Example Board');
		expect(row.job_description).toBe(CLEANED);
		expect(row.source_html_stripped).toBe(CLEANED);
		// Made by a model from the old text: dropped, to be made again.
		expect(row.description_compact).toBeNull();
		expect(row.description_compact_hash).toBeNull();
		expect(row.rescrape_message).toBe(`• Posted by: ${MARK} (Lead Recruiter)`);
		expect(row.responsibilities).toEqual(['Build services', `Report to ${MARK}`]);
		expect((await jobRow(elsewhere)).office_location).toBe(`Office of ${MARK}, Lisbon`);

		const [match] = await q(`SELECT * FROM job_matches WHERE job_id = $1`, [job]);
		expect(namesThem(match)).toBe(false);
		expect(match.score_factors).toEqual({ note: `Posted by ${MARK}` });
		expect(namesThem(await q(`SELECT * FROM job_match_history WHERE job_id = $1`, [job]))).toBe(
			false
		);
	});

	it('takes them out of the feed, the results page and the stored readings', async () => {
		const [feed] = await q(
			`SELECT title, content_text, raw, department, location_text, locations
			 FROM ats_postings WHERE id = $1`,
			[feedPosting]
		);
		expect(feed).toEqual({
			title: `Python Engineer, team of ${MARK}`,
			content_text: CLEANED,
			raw: { hiring_manager: { name: MARK }, office: 'Lisbon' },
			department: `Team ${MARK}`,
			location_text: `Office of ${MARK}, Lisbon`,
			locations: [{ text: `Office of ${MARK}, Lisbon`, city: 'Lisbon', country_code: 'PT' }]
		});

		const [page] = await q<{ stripped_html: string; extracted_jobs_json: string }>(
			`SELECT stripped_html, extracted_jobs_json FROM search_tasks WHERE id = $1`,
			[searchTask]
		);
		expect(page.stripped_html).toBe(
			`<li data-xxx="3">Backend Developer<br>Posted by <b>${MARK}</li>`
		);
		expect(JSON.parse(page.extracted_jobs_json)).toEqual([
			{ clickableId: 3, title: 'Backend Developer', company: `Posted by\n${MARK}` }
		]);

		for (const id of [reading, oldReading]) {
			const [read] = await q(`SELECT full_prompt, response, context FROM ai_chats WHERE id = $1`, [
				id
			]);
			expect(namesThem(read)).toBe(false);
			expect(JSON.parse(read.response as string)).toEqual({
				title: 'Backend Developer',
				job_poster: MARK,
				description: `Questions?\n${MARK}\n${MARK}`
			});
		}
	});

	// The expression Postgres narrows the table down with has to let through
	// every spelling the matcher removes. The unit test says so for the
	// expression as text. This is Postgres running it.
	it('finds every spelling in the feed, in the text and in the record', async () => {
		const remover = buildRemover(SPELLING_LIST);
		const rows = await q<{ external_id: string; content_text: string; raw: unknown }>(
			`SELECT external_id, content_text, raw FROM ats_postings WHERE external_id LIKE 'spelling-%'`
		);
		expect(rows).toHaveLength(2 * SPELLINGS.length);

		const left = rows
			.filter(
				(row) => remover.matches(row.content_text) || remover.matches(JSON.stringify(row.raw))
			)
			.map((row) => {
				const [, where, i] = /^spelling-(text|record)-(\d+)$/.exec(row.external_id)!;
				return `${where}: ${SPELLINGS[Number(i)]}`;
			});
		expect(left).toEqual([]);
	});

	it("leaves alone what users wrote themselves, and another job's vectors", async () => {
		expect(namesThem(await jobRow(typedIn))).toBe(true);
		for (const id of [letter, oldLetter]) {
			const [own] = await q<{ response: string }>(`SELECT response FROM ai_chats WHERE id = $1`, [
				id
			]);
			expect(own.response).toBe(`Dear ${NAME}, I would like to apply.`);
		}
		expect(
			await q(`SELECT unit_type, unit_id FROM content_embeddings ORDER BY unit_id, unit_type`)
		).toEqual([{ unit_type: 'job_query', unit_id: typedIn }]);
	});

	it('finds nothing left on a second pass, and is due again a day later', async () => {
		expect(await pass.applyRemovals()).toMatchObject({
			jobs: 0,
			feedPostings: 0,
			copies: 0,
			vectors: 0,
			leftInUsersTexts: 2
		});
		expect(await pass.removalPassDue()).toBe(false);
		const tomorrow = new Date(Date.now() + 25 * 60 * 60 * 1000);
		expect(await pass.removalPassDue(tomorrow)).toBe(true);
	});

	it('marks only the requests a pass ran with as done', async () => {
		// One that arrives while a pass is running was not run over what is
		// stored: it has to stay due. Seen here as a request added afterwards.
		const late = await list.addRemoval({ names: ['Jonas Weber'] }, { adminUserId: 'alex' });
		expect(await pass.removalPassDue()).toBe(true);
		await pass.applyRemovals();
		expect(await pass.removalPassDue()).toBe(false);
		expect(await list.deleteRemoval(late!.id)).toBe(true);
	});

	it('cleans a page where an import captures it, before a model reads it', async () => {
		expect(await capture.withoutListedPeopleIn(`<p>By <b>Dana</b>&nbsp;Reyes, ${EMAIL}</p>`)).toBe(
			`<p>By <b>${MARK}, ${MARK}</p>`
		);
		// What goes to the model next to the page: the listing's own words for it.
		expect(
			await capture.withoutListedPeopleInFields({
				title: `Assistant to ${NAME}`,
				company: undefined,
				location: 'Lisbon'
			})
		).toEqual({ title: `Assistant to ${MARK}`, company: undefined, location: 'Lisbon' });
	});

	it('finds the cleaned row again when the same posting is imported, and keeps it clean', async () => {
		// As a page that was cleaned where it was captured comes back from the
		// model: the mark where the name stood.
		const again = await upsertJob(
			posting('Backend Developer', `${MARK} (Lead Recruiter)`, CLEANED),
			'https://board.example.com/1',
			boardId,
			null,
			ALEX
		);
		// The same job, updated: not a second one made from the same posting.
		expect(again).toMatchObject({ id: job, created: false });

		// And as a way in that does not capture a page hands it over: as it was.
		const raw = await upsertJob(
			posting('Backend Developer', `${NAME} (Lead Recruiter)`),
			'https://board.example.com/1',
			boardId,
			null,
			ALEX
		);
		expect(raw).toMatchObject({ id: job, created: false });

		expect(await q(`SELECT id FROM jobs WHERE title = 'Backend Developer'`)).toHaveLength(1);
		const row = await jobRow(job);
		expect(namesThem(row)).toBe(false);
		expect(row.job_poster).toBe('Example Board');

		// The location is part of how a posting is recognised, and the import
		// cleans it the way the pass did.
		expect(
			await upsertJob(inTheirOffice(), 'https://board.example.com/5', boardId, null, ALEX)
		).toMatchObject({ id: elsewhere, created: false });
	});

	it('takes them out of a posting that comes in for the first time', async () => {
		const fresh = await upsertJob(
			posting('Platform Engineer', 'Acme Corp', `Mail your CV to ${EMAIL}, attn. dana  reyes.`),
			'https://board.example.com/2',
			boardId,
			null,
			ALEX
		);

		expect(fresh.created).toBe(true);
		const row = await jobRow(fresh.id!);
		expect(row.job_poster).toBe('Acme Corp');
		expect(row.job_description).toBe(`Mail your CV to ${MARK}, attn. ${MARK}.`);
		expect(row.source_html_stripped).toBe(row.job_description);
	});

	it('takes them out of every field of an import, and still knows the posting', async () => {
		const named = () =>
			upsertJob(
				{
					...posting('Assistant to Dana Reyes', null, 'A job.', 'Dana Reyes Recruitment'),
					// Any field an import fills, not a chosen few.
					location: 'Office of Dana Reyes, Lisbon',
					responsibilities: ['Report to Dana Reyes']
				},
				'https://board.example.com/4',
				boardId,
				null,
				ALEX
			);
		const first = await named();
		const second = await named();

		expect(second).toMatchObject({ id: first.id, created: false });
		expect(await jobRow(first.id!)).toMatchObject({
			title: `Assistant to ${MARK}`,
			company: `${MARK} Recruitment`,
			office_location: `Office of ${MARK}, Lisbon`,
			responsibilities: [`Report to ${MARK}`]
		});
	});

	it('lets them back in once the entry is taken off the list', async () => {
		const [{ id }] = await q<{ id: number }>(`SELECT id FROM posting_removals ORDER BY id LIMIT 1`);
		expect(await list.deleteRemoval(id)).toBe(true);

		const after = await upsertJob(
			posting('Site Reliability Engineer', 'Acme Corp', `Contact ${NAME}.`),
			'https://board.example.com/3',
			boardId,
			null,
			ALEX
		);
		expect((await jobRow(after.id!)).job_description).toBe(`Contact ${NAME}.`);
		// What was taken out before stays out.
		expect(namesThem(await jobRow(job))).toBe(false);
	});
});
