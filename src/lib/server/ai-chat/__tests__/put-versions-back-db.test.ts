/**
 * A changed message whose answer fails, against a real database: a scratch one
 * built from the migrations. The versions it replaced have to be back where they
 * were, whatever was written in between, and only a database has the ids, the
 * dates and the one-final rule they come back under.
 *
 * Needs a Postgres server it may create a database on, read from
 * SJS_POSTGRES_URL_HOST, like `texts/__tests__/live-text-db.test.ts`:
 *
 *   SJS_POSTGRES_URL_HOST=postgres://postgres:postgres@localhost:5432/smartjobseeker \
 *     npx vitest run src/lib/server/ai-chat/__tests__/put-versions-back-db.test.ts
 *
 * Skipped without one.
 */
import { drizzle } from 'drizzle-orm/node-postgres';
import { migrate } from 'drizzle-orm/node-postgres/migrator';
import { resolve } from 'node:path';
import pg from 'pg';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

// oss's test setup mocks the database and the environment for every test;
// this one runs against a real database, so it takes both back.
vi.unmock('#lib/server/db/index.ts');
vi.unmock('#lib/tools/get-env.ts');

const SCRATCH = 'sjs_test_put_versions_back';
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

describeDb('the versions a failed turn was to replace', () => {
	let admin: pg.Client;
	let client: pg.Client;
	let engine: typeof import('../entity-versions');
	let letter: number;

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
		await client.query(
			`INSERT INTO users (id, email, is_approved) VALUES ('alex', 'alex@example.com', true)`
		);
		await client.query(
			`INSERT INTO profiles (id, user_id, title) VALUES (101, 'alex', 'Backend Developer')`
		);
		await client.query(`INSERT INTO applications (id, profile_id) VALUES (201, 101)`);
		await client.query(
			`INSERT INTO ai_chats (id, profile_id, system_prompt, user_prompt)
			 VALUES (1, 101, '', ''), (2, 101, '', '')`
		);

		// The app's db module reads these when it is first imported.
		process.env.SJS_POSTGRES_URL_HOST = urlFor(SCRATCH);
		process.env.SJS_POSTGRES_URL_DOCKER = urlFor(SCRATCH);
		process.env.SJS_DATABASE_URL = urlFor(SCRATCH);
		engine = await import('../entity-versions');
	}, 120_000);

	afterAll(async () => {
		await client?.end();
		await admin?.query(`DROP DATABASE IF EXISTS ${SCRATCH} WITH (FORCE)`);
		await admin?.end();
	});

	beforeEach(async () => {
		const { rows } = await client.query(
			`INSERT INTO application_letters (application_id) VALUES (201) RETURNING id`
		);
		letter = rows[0].id;
	});

	/** Each a day after the one before, as the trail of a real letter has them. */
	async function versions(
		...rows: { content: string | null; source: string; ai_chat?: number; final?: boolean }[]
	): Promise<number[]> {
		const ids: number[] = [];
		for (const [day, row] of rows.entries()) {
			const { rows: made } = await client.query(
				`INSERT INTO letter_versions (letter, content, source, ai_chat, final, date_created)
				 VALUES ($1, $2, $3, $4, $5, timestamptz '2026-03-01 10:00:00.123456Z' + $6 * interval '1 day')
				 RETURNING id`,
				[letter, row.content, row.source, row.ai_chat ?? null, row.final ?? false, day]
			);
			ids.push(made[0].id);
		}
		await engine.syncLiveText(engine.LETTER_VERSIONS, letter);
		return ids;
	}
	const trail = async () =>
		(
			await client.query(
				`SELECT id, content, source, ai_chat, final, date_trunc('milliseconds', date_created) AS date
				 FROM letter_versions WHERE letter = $1 ORDER BY id`,
				[letter]
			)
		).rows;
	const text = async () =>
		(await client.query(`SELECT content FROM application_letters WHERE id = $1`, [letter])).rows[0]
			.content;
	const trim = async (fromId: number, lastId: number) =>
		(await engine.trimVersionsFrom(engine.LETTER_VERSIONS, letter, fromId, lastId)).trail;
	const putBack = (trimmed: Awaited<ReturnType<typeof trim>>) =>
		engine.putVersionsBack(engine.LETTER_VERSIONS, letter, trimmed);

	it('are where they were, with the text and the thread', async () => {
		const [, second, third] = await versions(
			{ content: 'One.', source: 'ai_generation', ai_chat: 1 },
			{ content: 'Two.', source: 'ai_revision', ai_chat: 2 },
			{ content: 'Mine.', source: 'manual_edit' }
		);
		const before = await trail();

		const trimmed = await trim(second, third);
		expect(await trail()).toHaveLength(1);
		expect(await text()).toBe('One.');

		expect(await putBack(trimmed)).toBe(2);
		expect(await trail()).toEqual(before);
		expect(await text()).toBe('Mine.');
	});

	it('come back without the draft the failed turn kept as typed', async () => {
		const [, draft] = await versions(
			{ content: null, source: 'ai_advice', ai_chat: 1 },
			{ content: 'A draft.', source: 'ai_generation', ai_chat: 2 }
		);
		const before = await trail();

		const trimmed = await trim(draft, draft);
		// What a followup does with the text on the row before it asks the model.
		await engine.ensureBaselineVersion(engine.LETTER_VERSIONS, letter, await text());
		expect(await trail()).toMatchObject([
			{ content: 'A draft.', source: 'manual_edit' },
			{ content: null, source: 'ai_advice' }
		]);

		await putBack(trimmed);
		expect(await trail()).toEqual(before);
	});

	it('go before what the applicant saved in the meantime', async () => {
		const [, second] = await versions(
			{ content: 'One.', source: 'manual_edit' },
			{ content: 'Two.', source: 'ai_revision', ai_chat: 2 }
		);
		const trimmed = await trim(second, second);
		await engine.recordVersion(engine.LETTER_VERSIONS, {
			entityId: letter,
			content: 'Saved while waiting.',
			source: 'manual_edit'
		});

		await putBack(trimmed);
		expect((await trail()).map((v) => v.content)).toEqual(['One.', 'Two.', 'Saved while waiting.']);
		expect(await text()).toBe('Saved while waiting.');
	});

	it('leave the final mark where it was put in the meantime', async () => {
		const [first, second] = await versions(
			{ content: 'One.', source: 'manual_edit' },
			{ content: 'Two.', source: 'manual_edit', final: true }
		);
		const trimmed = await trim(second, second);
		await client.query(`UPDATE letter_versions SET final = true WHERE id = $1`, [first]);

		await putBack(trimmed);
		expect((await trail()).map((v) => v.final)).toEqual([true, false]);
		expect(await text()).toBe('One.');
	});

	it('do not bring back one deleted in the meantime', async () => {
		const [first, second] = await versions(
			{ content: 'One.', source: 'manual_edit' },
			{ content: 'Two.', source: 'manual_edit' }
		);
		const trimmed = await trim(second, second);
		await client.query(`DELETE FROM letter_versions WHERE id = $1`, [first]);

		await putBack(trimmed);
		expect((await trail()).map((v) => v.id)).toEqual([second]);
	});
});
