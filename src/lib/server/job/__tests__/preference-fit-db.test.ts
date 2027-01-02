/**
 * The preference fit and the total score against a real database: a scratch
 * one built from the migrations.
 *
 * - the total follows both halves, since the database works it out;
 * - the job list ranks and filters on the total, not on the profile's half;
 * - a changed preference reorders the list by itself;
 * - an address is found on the map, and its distance counts, also for a job that
 *   is on nobody's list yet;
 * - 0 stays the sign of "not a match", so a bad fit never makes one.
 *
 * Needs a Postgres server it may create a database on, read from
 * SJS_POSTGRES_URL_HOST (see hand-added-jobs-db.test.ts). Skipped without one.
 */
import { drizzle } from 'drizzle-orm/node-postgres';
import { migrate } from 'drizzle-orm/node-postgres/migrator';
import { resolve } from 'node:path';
import pg from 'pg';
import { afterAll, beforeAll, expect, it, vi } from 'vitest';
import { describeDb, openScratch, urlFor } from '#lib/test-utils/scratch-db.ts';

vi.unmock('#lib/server/db/index.ts');
vi.unmock('#lib/tools/get-env.ts');

const SCRATCH = 'sjs_test_preference_fit';
const PROFILE = 402;

/** The better the profile fits, the worse the job does: 1 underpays, 2 is abroad, 3 is silent, 4 fits. */
const JOBS = [
	{ id: 1, score: 100, pay: 0.3, place: 'Utrecht, Netherlands' },
	{ id: 2, score: 95, pay: 1.2, place: 'Lisbon, Portugal' },
	{ id: 3, score: 92, pay: null, place: 'Utrecht, Netherlands' },
	{ id: 4, score: 88, pay: 1, place: 'Utrecht, Netherlands' },
	{ id: 5, score: 0, pay: 0.3, place: 'Lisbon, Portugal' }
];

describeDb('the preference fit of a match', () => {
	let admin: pg.Client;
	let client: pg.Client;
	let app: typeof import('#lib/server/db/index.ts');
	let list: typeof import('../list-jobs.ts');
	let store: typeof import('../preference-fit-store.ts');
	let preferences: typeof import('../match-preferences.ts');

	beforeAll(async () => {
		admin = await openScratch(SCRATCH);
		client = new pg.Client({ connectionString: urlFor(SCRATCH) });
		await client.connect();
		await migrate(drizzle(client), {
			migrationsFolder: resolve(import.meta.dirname, '../../../../../drizzle')
		});
		await client.query(
			`INSERT INTO users (id, email, is_approved) VALUES ('alex', 'alex@example.com', true)`
		);
		await client.query(
			`INSERT INTO profiles (id, user_id, title, location, salary_employed)
			 VALUES ($1, 'alex', 'Backend Developer', 'Haarlem, Netherlands', '{"amount": 5000}')`,
			[PROFILE]
		);
		await client.query(
			`INSERT INTO match_config (profile_id, work_location) VALUES ($1, '["Remote"]')`,
			[PROFILE]
		);
		for (const job of JOBS) {
			await client.query(
				`INSERT INTO jobs (id, title, company, status, office_location, work_location, date_posted, date_created)
				 VALUES ($1, 'Engineer', 'Acme Corp', 'hiring', $2, '["remote"]', now(), now())`,
				[job.id, job.place]
			);
			await client.query(`INSERT INTO job_importers (job_id, profile_id) VALUES ($1, $2)`, [
				job.id,
				PROFILE
			]);
			await client.query(
				`INSERT INTO job_matches (job_id, profile_id, score, pay_ratio) VALUES ($1, $2, $3, $4)`,
				[job.id, PROFILE, job.score, job.pay]
			);
		}
		process.env.SJS_POSTGRES_URL_HOST = urlFor(SCRATCH);
		process.env.SJS_POSTGRES_URL_DOCKER = urlFor(SCRATCH);
		process.env.SJS_DATABASE_URL = urlFor(SCRATCH);
		app = await import('#lib/server/db/index.ts');
		list = await import('../list-jobs.ts');
		store = await import('../preference-fit-store.ts');
		preferences = await import('../match-preferences.ts');
	}, 120_000);

	afterAll(async () => {
		if (app) await Promise.all([app.db.$client.end(), app.dbDirect.$client.end()]);
		await client?.end();
		if (admin) {
			await admin.query(`DROP DATABASE IF EXISTS ${SCRATCH} WITH (FORCE)`);
			await admin.end();
		}
	});

	async function totals(): Promise<Record<number, number>> {
		const { rows } = await client.query('SELECT job_id, total_score FROM job_matches');
		return Object.fromEntries(rows.map((r) => [r.job_id, r.total_score]));
	}

	async function top(minScore = '') {
		const filters = {
			...list.parseJobListFilters(new URL('http://x/jobs')),
			sort: 'top',
			minScore
		};
		return (await list.listJobs(PROFILE, filters, 0)).jobs.map((j) => j.id);
	}

	it('is the profile score until the fit is worked out', async () => {
		expect(await totals()).toEqual({ 1: 100, 2: 95, 3: 92, 4: 88, 5: 0 });
	});

	it('weighs the score, and ranks and filters the list on the result', async () => {
		const run = await store.refreshPreferenceFit({ all: true });
		expect(run).toEqual({ checked: 5, changed: 5 });
		// Pay at 30% of the ask; 85% for abroad; 10% for silence; all as wanted.
		expect(await totals()).toEqual({ 1: 15, 2: 81, 3: 83, 4: 88, 5: 0 });
		expect(await top()).toEqual([4, 3, 2, 1]);
		expect(await top('82')).toEqual([4, 3]);
	});

	it('writes nothing when nothing changed', async () => {
		expect((await store.refreshPreferenceFit({ profileId: PROFILE })).changed).toBe(0);
	});

	it('follows a new score by itself', async () => {
		await client.query('UPDATE job_matches SET score = 50 WHERE job_id = 4');
		expect((await totals())[4]).toBe(50);
		await client.query('UPDATE job_matches SET score = 88 WHERE job_id = 4');
	});

	it('follows a saved preference before the save returns', async () => {
		await preferences.writeMatchPreferences(PROFILE, { remote_abroad: true });
		expect((await totals())[2]).toBe(95);
		expect(await top()).toEqual([2, 4, 3, 1]);
	});

	it('looks a place up again without the words around its name', async () => {
		await client.query(
			`INSERT INTO places (id, kind, name, label, country_code, countries, lat, lon, population, names, tsv)
			 VALUES (1, 'city', 'Zürich', 'Zürich, Switzerland', 'CH', '{CH}', 47.37, 8.55, 400000, '{zurich}', to_tsvector('simple', 'zurich'))`
		);
		await preferences.writeMatchPreferences(PROFILE, { remote_abroad: false });
		await client.query(
			`UPDATE jobs SET office_location = 'Zürich Metropolitan Area (Remote)' WHERE id = 4`
		);
		await store.refreshPreferenceFit({ jobId: 4 });
		const { rows } = await client.query(
			'SELECT preference_parts FROM job_matches WHERE job_id = 4'
		);
		expect(rows[0].preference_parts).toContainEqual({
			key: 'location',
			fit: 0.85,
			note: 'Remote, but listed for Zürich Metropolitan Area, Switzerland'
		});
	});

	it('measures the distance to the town of an address', async () => {
		// A town only: the picker never offers it, so nothing but this lookup finds it.
		await client.query(
			`INSERT INTO places (id, kind, name, label, country_code, countries, lat, lon, population, names, tsv)
			 VALUES (2, 'town', 'Zwolle', 'Zwolle, Overijssel, Netherlands', 'NL', '{NL}', 52.51, 6.09, 0, '{zwolle}', '')`
		);
		await client.query(`UPDATE profiles SET place = $2 WHERE id = $1`, [
			PROFILE,
			JSON.stringify({
				id: 3,
				kind: 'city',
				name: 'Alkmaar',
				label: 'Alkmaar, North Holland, Netherlands',
				country: 'NL',
				countries: ['NL'],
				lat: 52.63,
				lon: 4.75
			})
		]);
		await client.query(
			`UPDATE jobs SET office_location = 'Dorpsstraat 1, 8000 AA Zwolle', work_location = '["hybrid"]' WHERE id = 3`
		);
		await store.refreshPreferenceFit({ jobId: 3 });
		const { rows } = await client.query(
			'SELECT preference_parts FROM job_matches WHERE job_id = 3'
		);
		expect(rows[0].preference_parts).toContainEqual(
			expect.objectContaining({
				key: 'location',
				note: 'Dorpsstraat 1, 8000 AA Zwolle, about 92 km away'
			})
		);
	});

	it('gives the same for a job that is on nobody’s list yet', async () => {
		const job = {
			title: 'Engineer',
			company: 'Acme Corp',
			office_location: 'Dorpsstraat 1, 8000 AA Zwolle',
			work_location: ['hybrid'],
			job_types: ['full-time']
		};
		const reach = await store.readReach(PROFILE);
		const { rows } = await client.query(
			'SELECT preference_parts FROM job_matches WHERE job_id = 3'
		);
		const stored = rows[0].preference_parts.find((p: { key: string }) => p.key === 'location');
		expect(await store.placeFit(job, reach)).toEqual(stored);
		expect((await store.placeFit({ ...job, work_location: ['remote'] }, reach))?.fit).toBe(1);
		// Somebody who has not said where they can work.
		expect(await store.placeFit(job, { ...reach, countries: [] })).toBeNull();
	});
});
