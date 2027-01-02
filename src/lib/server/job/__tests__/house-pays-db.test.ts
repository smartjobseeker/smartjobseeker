/**
 * What the matcher loop still scores for an account with nothing left: the jobs this
 * server found for it, which we pay for, against a real database. Its own imports
 * wait, and so does a job of ours it asks to have scored again.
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

const SCRATCH = 'sjs_test_house_pays';
const PROFILE = 101;
const OURS = 1;
const OURS_AGAIN = 2;
const OURS_SCORED = 3;
const THEIRS = 4;
const TYPED_IN = 5;

describeDb('the jobs we pay for', () => {
	let admin: pg.Client;
	let client: pg.Client;
	let matcher: typeof import('../matcher.ts');

	const config = {
		id: 1,
		profile_id: PROFILE,
		job_types: ['full_time'],
		experience_levels: null,
		work_location: ['remote'],
		locations: null,
		places: null
	};
	const unmatched = async (options?: { onTheHouse?: boolean }) =>
		(await matcher.getUnmatchedJobs(PROFILE, config, ['Python'], 50, [], options))
			.map((job) => job.id)
			.sort();

	beforeAll(async () => {
		admin = await openScratch(SCRATCH);
		client = new pg.Client({ connectionString: urlFor(SCRATCH) });
		await client.connect();
		await migrate(drizzle(client), { migrationsFolder: MIGRATIONS });
		await client.query(`
			INSERT INTO users (id, email, is_approved) VALUES ('alex', 'alex@example.com', true);
			INSERT INTO profiles (id, user_id, title) VALUES (${PROFILE}, 'alex', 'Backend Developer');
			INSERT INTO jobs (id, title, company, job_description, work_location, job_types, skills_required, status)
				SELECT n, 'Engineer ' || n, 'Acme', 'We build with Python.', '["remote"]', '["full_time"]', '["Python"]', 'hiring'
				FROM generate_series(1, 5) n;
			INSERT INTO job_importers (job_id, profile_id, source) VALUES
				(${OURS}, ${PROFILE}, 'corpus'), (${OURS_AGAIN}, ${PROFILE}, 'corpus'),
				(${OURS_SCORED}, ${PROFILE}, 'corpus'), (${THEIRS}, ${PROFILE}, 'task'),
				(${TYPED_IN}, ${PROFILE}, 'manual');
			INSERT INTO job_matches (job_id, profile_id, score, rescore_requested_at) VALUES
				(${OURS_AGAIN}, ${PROFILE}, 60, now()), (${OURS_SCORED}, ${PROFILE}, 60, NULL);
		`);
		process.env.SJS_POSTGRES_URL_HOST = urlFor(SCRATCH);
		process.env.SJS_POSTGRES_URL_DOCKER = urlFor(SCRATCH);
		process.env.SJS_DATABASE_URL = urlFor(SCRATCH);
		matcher = await import('../matcher.ts');
	}, 120_000);

	afterAll(async () => {
		await client?.end();
		await admin?.query(`DROP DATABASE IF EXISTS ${SCRATCH} WITH (FORCE)`);
		await admin?.end();
	});

	it('are the only ones left to score once the plan is used up', async () => {
		expect(await unmatched()).toEqual([OURS, OURS_AGAIN, THEIRS, TYPED_IN]);
		expect(await unmatched({ onTheHouse: true })).toEqual([OURS]);
	});

	it('are the ones the loop charges nothing for', async () => {
		const ours: number[] = [];
		for (const id of await unmatched()) {
			const source = await matcher.importSource(PROFILE, id);
			if (matcher.housePays(source, await matcher.readStoredMatch(PROFILE, id))) ours.push(id);
		}
		expect(ours).toEqual(await unmatched({ onTheHouse: true }));
	});
});
