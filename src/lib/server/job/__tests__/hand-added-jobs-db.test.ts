/**
 * Jobs the applicant added by hand, against a real database: a scratch
 * database built from the migrations, one account with two profiles, and the
 * app's own writer, matcher queries and duplicate check.
 *
 * Two rules are stated as SQL, and the unit tests can only read them as text
 * (oss `job/__tests__/eligibility.test.ts`). This runs them:
 *
 * - a job added by hand passes the profile's preferences (work arrangement,
 *   employment type, experience level), and a job an import task brought in
 *   that misses the same preference does not (oss `job/eligibility.ts`,
 *   `handAddedEscape`);
 * - the add page's duplicate check finds a job the profile holds by its
 *   address or by its title and company written a little differently, and
 *   never one only another profile holds (oss `jobs/held-duplicate.ts`);
 * - several postings added at once are one batch, and undoing it deletes
 *   the jobs nobody else holds and keeps one the profile has applied to
 *   since (oss `jobs/add-job-batch.ts`).
 *
 * Needs a Postgres server it may create a database on, read from
 * SJS_POSTGRES_URL_HOST. The dev stack's, from the host:
 *
 *   SJS_POSTGRES_URL_HOST=postgres://postgres:postgres@localhost:5432/smartjobseeker \
 *     npx vitest run src/lib/server/job/__tests__/hand-added-jobs-db.test.ts
 *
 * Skipped without one, so the suite stays runnable anywhere.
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

const SCRATCH = 'sjs_test_hand_added_jobs';
const baseUrl = process.env.SJS_POSTGRES_URL_HOST;
const urlFor = (database: string) => {
	const u = new URL(baseUrl!);
	u.pathname = `/${database}`;
	return u.toString();
};

// Adding a job queues a match for it; nothing here needs Redis.
vi.mock('#lib/server/queue/match-queue.ts', () => ({
	enqueueMatchJob: async () => {}
}));

let admin: pg.Client;
let client: pg.Client;

async function q<T = Record<string, unknown>>(text: string, values: unknown[] = []): Promise<T[]> {
	return (await client.query(text, values)).rows as T[];
}

const ALEX = 301;
const ALEX_SECOND = 302;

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

describeDb('jobs added by hand', () => {
	let matcher: typeof import('../matcher.js');
	let addJob: typeof import('#lib/server/jobs/add-manual-job.ts');
	let held: typeof import('#lib/server/jobs/held-duplicate.ts');
	let batch: typeof import('#lib/server/jobs/add-job-batch.ts');
	let app: typeof import('#lib/server/db/index.ts');

	/** Onsite, added by hand: outside the remote-only preference, scored anyway. */
	let handAdded: number;
	/** Onsite, brought in by an import task: filtered out. */
	let imported: number;

	/** Remote only, full-time only. */
	const config = {
		id: 1,
		profile_id: ALEX,
		job_types: ['full_time'],
		experience_levels: null,
		work_location: ['remote'],
		locations: null,
		places: null
	};
	const skills = ['Python'];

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
		await q(
			`INSERT INTO profiles (id, user_id, title) VALUES ($1, 'alex', 'Backend Developer'), ($2, 'alex', 'Data Engineer')`,
			[ALEX, ALEX_SECOND]
		);
		// The app's db module reads these when it is first imported.
		process.env.SJS_POSTGRES_URL_HOST = urlFor(SCRATCH);
		process.env.SJS_POSTGRES_URL_DOCKER = urlFor(SCRATCH);
		process.env.SJS_DATABASE_URL = urlFor(SCRATCH);
		app = await import('#lib/server/db/index.ts');
		matcher = await import('../matcher.js');
		addJob = await import('#lib/server/jobs/add-manual-job.ts');
		held = await import('#lib/server/jobs/held-duplicate.ts');
		batch = await import('#lib/server/jobs/add-job-batch.ts');

		handAdded = await addJob.insertManualJob(
			ALEX,
			{
				title: 'Développeur Backend',
				company: 'Acme Corp.',
				office_location: 'Lisbon',
				source_url: 'https://careers.example.com/42',
				job_description: 'We build with Python, in the office.',
				work_location: ['onsite'],
				job_types: ['full_time']
			},
			null,
			true
		);
		[{ id: imported }] = await q<{ id: number }>(
			`INSERT INTO jobs (title, company, job_description, work_location, job_types, skills_required, status)
			 VALUES ('Platform Engineer', 'Globex', 'We build with Python.', '["onsite"]', '["full_time"]', '["Python"]', 'hiring')
			 RETURNING id`
		);
		await q(`INSERT INTO job_importers (job_id, profile_id, source) VALUES ($1, $2, 'task')`, [
			imported,
			ALEX
		]);
	}, 120_000);

	afterAll(async () => {
		// The app's pools first, or dropping the database kills their connections under them.
		if (app) await Promise.all([app.db.$client.end(), app.dbDirect.$client.end()]);
		await client?.end();
		if (admin) {
			await admin.query(`DROP DATABASE IF EXISTS ${SCRATCH} WITH (FORCE)`);
			await admin.end();
		}
	});

	it('writes the job with its importer row marked as added by hand', async () => {
		const [row] = await q<{ created_manually: boolean; source: string; work_location: string[] }>(
			`SELECT j.created_manually, ji.source, j.work_location FROM jobs j
			   JOIN job_importers ji ON ji.job_id = j.id AND ji.profile_id = $2
			  WHERE j.id = $1`,
			[handAdded, ALEX]
		);
		expect(row).toMatchObject({ created_manually: true, source: 'manual' });
		expect(await matcher.importSource(ALEX, handAdded)).toBe('manual');
		expect(await matcher.importSource(ALEX, imported)).toBe('task');
		expect(await matcher.importSource(ALEX_SECOND, handAdded)).toBeNull();
	});

	it('scores a hand-added job outside the preferences, and not an imported one', async () => {
		const eligible = (await matcher.filterEligibleJobs(ALEX, config, skills)).map((j) => j.id);
		expect(eligible).toEqual([handAdded]);

		const unmatched = (await matcher.getUnmatchedJobs(ALEX, config, skills, 50)).map((j) => j.id);
		expect(unmatched).toEqual([handAdded]);

		// The cycle labels the other one as filtered out, with its reasons.
		const ineligible = await matcher.getIneligibleUnmatchedJobs(ALEX, config, skills, 50);
		expect(ineligible.map((j) => j.id)).toEqual([imported]);
	});

	it('agrees with the in-memory twin', async () => {
		const [hand] = await matcher.filterEligibleJobs(ALEX, config, skills, [handAdded]);
		expect(matcher.checkEligibility(hand, config, skills, true, true)).toBeNull();
		expect(matcher.preferenceMisses(hand, config)).toEqual([
			expect.stringContaining('Work location mismatch')
		]);
		const [other] = await matcher.getIneligibleUnmatchedJobs(ALEX, config, skills, 50);
		expect(matcher.checkEligibility(other, config, skills, true, false)).toEqual([
			expect.stringContaining('Work location mismatch')
		]);
	});

	it('still filters a hand-added job with nothing to score', async () => {
		const empty = await addJob.insertManualJob(
			ALEX,
			{ title: 'Untitled lead', work_location: ['remote'] },
			null,
			true
		);
		const eligible = (await matcher.filterEligibleJobs(ALEX, config, skills)).map((j) => j.id);
		expect(eligible).not.toContain(empty);
		await q(`DELETE FROM job_importers WHERE job_id = $1`, [empty]);
		await q(`DELETE FROM jobs WHERE id = $1`, [empty]);
	});

	it('finds a held job by its address', async () => {
		expect(
			await held.findHeldDuplicate(ALEX, { source_url: 'https://careers.example.com/42' })
		).toMatchObject({ id: handAdded });
	});

	it('finds a held job by title and company written differently', async () => {
		expect(
			await held.findHeldDuplicate(ALEX, { title: 'développeur  backend', company: 'ACME corp' })
		).toMatchObject({ id: handAdded });
		// Both are needed: the company alone is not the job.
		expect(await held.findHeldDuplicate(ALEX, { company: 'Acme Corp.' })).toBeNull();
		expect(
			await held.findHeldDuplicate(ALEX, { title: 'Frontend Developer', company: 'Acme Corp.' })
		).toBeNull();
	});

	it("never reports another profile's job", async () => {
		expect(
			await held.findHeldDuplicate(ALEX_SECOND, {
				source_url: 'https://careers.example.com/42',
				title: 'Développeur Backend',
				company: 'Acme Corp.'
			})
		).toBeNull();
	});

	it('adds several postings as one batch, and undoes it', async () => {
		const posting = (title: string, closes_on: string | null = null) => ({
			job: { title, company: 'Initech', job_description: `${title} at Initech`, closes_on },
			parseToken: null,
			// No model here: each is written from the fields sent.
			parseFailed: true
		});
		const { batchId, jobIds } = await batch.addJobBatch(ALEX, [
			posting('Data Engineer', '2027-03-14'),
			posting('Product Designer'),
			posting('QA Engineer')
		]);
		expect(batch.isBatchId(batchId)).toBe(true);
		expect((await batch.listJobBatch(ALEX, batchId)).map((j) => [j.title, j.closes_on])).toEqual([
			['Data Engineer', '2027-03-14'],
			['Product Designer', null],
			['QA Engineer', null]
		]);
		// Another profile sees nothing of it.
		expect(await batch.listJobBatch(ALEX_SECOND, batchId)).toEqual([]);
		expect(await batch.undoJobBatch(ALEX_SECOND, batchId)).toEqual({ removed: 0, kept: 0 });

		// Applied to since: the application holds it, so undo leaves it.
		await q(`INSERT INTO applications (profile_id, job_id, status) VALUES ($1, $2, 'applied')`, [
			ALEX,
			jobIds[1]
		]);
		expect(await batch.undoJobBatch(ALEX, batchId)).toEqual({ removed: 2, kept: 1 });
		const left = await q<{ id: number }>(`SELECT id FROM jobs WHERE id = ANY($1) ORDER BY id`, [
			jobIds
		]);
		expect(left.map((r) => r.id)).toEqual([jobIds[1]]);
		expect(await batch.listJobBatch(ALEX, batchId)).toEqual([]);
	});
});
