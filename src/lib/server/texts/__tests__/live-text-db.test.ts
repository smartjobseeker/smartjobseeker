/**
 * Two writes to a letter at once, against a real database: a scratch one built
 * from the migrations. The text on the letter has to be the newest version's,
 * whichever of the two writes it last, and only a database can hold one back.
 * The first two writes to a text no version holds yet make one version of it.
 *
 * Needs a Postgres server it may create a database on, read from
 * SJS_POSTGRES_URL_HOST, like `job/__tests__/posting-removal-db.test.ts`:
 *
 *   SJS_POSTGRES_URL_HOST=postgres://postgres:postgres@localhost:5432/smartjobseeker \
 *     npx vitest run src/lib/server/texts/__tests__/live-text-db.test.ts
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

const SCRATCH = 'sjs_test_live_text';
const baseUrl = process.env.SJS_POSTGRES_URL_HOST;
const urlFor = (database: string) => {
	const u = new URL(baseUrl!);
	u.pathname = `/${database}`;
	return u.toString();
};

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

describeDb('the text of a letter written twice at once', () => {
	let admin: pg.Client;
	let client: pg.Client;
	/** Another write that has the letter's row. */
	let other: pg.Client;
	let engine: typeof import('#lib/server/ai-chat/entity-versions.ts');
	let letter: number;

	beforeAll(async () => {
		admin = new pg.Client({ connectionString: urlFor('postgres') });
		await admin.connect();
		await admin.query(`DROP DATABASE IF EXISTS ${SCRATCH} WITH (FORCE)`);
		await admin.query(`CREATE DATABASE ${SCRATCH}`);
		client = new pg.Client({ connectionString: urlFor(SCRATCH) });
		other = new pg.Client({ connectionString: urlFor(SCRATCH) });
		await client.connect();
		await other.connect();
		await migrate(drizzle(client), {
			migrationsFolder: resolve(import.meta.dirname, '../../../../../drizzle')
		});
		await client.query(
			`INSERT INTO users (id, email, is_approved) VALUES ('alex', 'alex@example.com', true)`
		);
		await client.query(
			`INSERT INTO profiles (id, user_id, title) VALUES (101, 'alex', 'Backend Developer')`
		);
		await client.query(`INSERT INTO applications (id, profile_id) VALUES (201, 101)`);
		const { rows } = await client.query(
			`INSERT INTO application_letters (application_id) VALUES (201) RETURNING id`
		);
		letter = rows[0].id;

		// The app's db module reads these when it is first imported.
		process.env.SJS_POSTGRES_URL_HOST = urlFor(SCRATCH);
		process.env.SJS_POSTGRES_URL_DOCKER = urlFor(SCRATCH);
		process.env.SJS_DATABASE_URL = urlFor(SCRATCH);
		engine = await import('#lib/server/ai-chat/entity-versions.ts');
	}, 120_000);

	afterAll(async () => {
		await other?.end();
		await client?.end();
		await admin?.query(`DROP DATABASE IF EXISTS ${SCRATCH} WITH (FORCE)`);
		await admin?.end();
	});

	/** Until a query of the app waits for the row `other` holds. */
	const heldBack = () =>
		expect
			.poll(
				async () =>
					(
						await client.query(
							`SELECT 1 FROM pg_stat_activity WHERE datname = $1 AND wait_event_type = 'Lock'`,
							[SCRATCH]
						)
					).rowCount,
				{ timeout: 5000 }
			)
			.toBe(1);

	it('is the newest version, also when the older write ends last', async () => {
		await other.query('BEGIN');
		await other.query(`UPDATE application_letters SET sort = 1 WHERE id = $1`, [letter]);

		const older = engine.recordVersion(engine.LETTER_VERSIONS, {
			entityId: letter,
			content: 'The older one.',
			source: 'manual_edit'
		});
		await heldBack();
		await client.query(
			`INSERT INTO letter_versions (letter, content, source)
			 VALUES ($1, 'The newer one.', 'manual_edit')`,
			[letter]
		);
		await other.query('COMMIT');
		await older;

		const { rows } = await client.query(`SELECT content FROM application_letters WHERE id = $1`, [
			letter
		]);
		expect(rows[0].content).toBe('The newer one.');
	});

	it('becomes one version when two first writes find advice beside it', async () => {
		for (let round = 0; round < 20; round++) {
			const { rows: made } = await client.query(
				`INSERT INTO application_letters (application_id, content) VALUES (201, 'Typed.') RETURNING id`
			);
			const id = made[0].id;
			await client.query(
				`INSERT INTO letter_versions (letter, content, source, ai_feedback)
				 VALUES ($1, NULL, 'ai_advice', 'First'), ($1, NULL, 'ai_advice', 'Second')`,
				[id]
			);
			await Promise.all(
				[1, 2, 3].map(() => engine.ensureBaselineVersion(engine.LETTER_VERSIONS, id, 'Typed.'))
			);
			const { rows } = await client.query(
				`SELECT coalesce(content, ai_feedback) AS says FROM letter_versions WHERE letter = $1 ORDER BY id`,
				[id]
			);
			expect(rows.map((version) => version.says)).toEqual(['Typed.', 'First', 'Second']);
		}
	});
});
