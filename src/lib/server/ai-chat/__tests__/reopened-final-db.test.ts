/**
 * What happens to the final mark when the applicant goes on after it, against a
 * real database: a scratch one built from the migrations. The conditions are
 * subqueries over the letter's other versions, which a mocked database does not run.
 *
 * Needs SJS_POSTGRES_URL_HOST, like `put-versions-back-db.test.ts`. Skipped without it.
 */
import { drizzle } from 'drizzle-orm/node-postgres';
import { migrate } from 'drizzle-orm/node-postgres/migrator';
import { resolve } from 'node:path';
import pg from 'pg';
import { afterAll, beforeAll, beforeEach, expect, it, vi } from 'vitest';
import { describeDb, openScratch, urlFor } from '#lib/test-utils/scratch-db.ts';
import type { VersionMark } from '#lib/texts/text-marks.ts';

// oss's test setup mocks the database and the environment for every test;
// this one runs against a real database, so it takes both back.
vi.unmock('#lib/server/db/index.ts');
vi.unmock('#lib/tools/get-env.ts');

const SCRATCH = 'sjs_test_reopened_final';

describeDb('a letter that goes on after its final version', () => {
	let admin: pg.Client;
	let client: pg.Client;
	let engine: typeof import('../entity-versions');
	let marks: typeof import('#lib/server/texts/version-marks.ts');
	let letter: number;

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
		marks = await import('#lib/server/texts/version-marks.ts');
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

	const write = async (
		content: string,
		source: 'manual_edit' | 'ai_revision' | 'agent_revision' = 'manual_edit',
		approved = false
	) =>
		(
			await engine.recordVersion(engine.LETTER_VERSIONS, {
				entityId: letter,
				content,
				source,
				approved
			})
		).id;
	const mark = (id: number, as: VersionMark) =>
		marks.markVersion(engine.LETTER_VERSIONS, letter, id, as, null, '2026-03-05');
	const removeFrom = (id: number, lastShownId = id) =>
		engine.deleteVersionEntry(engine.LETTER_VERSIONS, letter, id, {
			scope: 'turn',
			committedContent: null,
			lastShownId
		});
	/** What the letter says, and which version is final and which was. */
	const stands = async () => {
		const { rows } = await client.query(
			`SELECT l.content AS text,
				(SELECT content FROM letter_versions WHERE letter = l.id AND final) AS final,
				(SELECT content FROM letter_versions WHERE letter = l.id AND was_final) AS was
			 FROM application_letters l WHERE l.id = $1`,
			[letter]
		);
		return rows[0];
	};

	it('is a draft again once they type a newer version', async () => {
		await mark(await write('One.'), 'final');
		await write('Two.');
		expect(await stands()).toEqual({ text: 'Two.', final: null, was: 'One.' });
	});

	it('takes no text over the limit, and no version past the last it keeps', async () => {
		await write('One.');
		await expect(write('x'.repeat(engine.VERSION_CHARS_MAX + 1))).rejects.toThrow('over the limit');

		const refusal = (content: string) =>
			engine.versionRefusal(engine.LETTER_VERSIONS, letter, content);
		expect(await refusal('x'.repeat(engine.VERSION_CHARS_MAX + 1))).toContain('characters');
		expect(await refusal('Two.')).toBeNull();
		await client.query(
			`INSERT INTO letter_versions (letter, content, source)
			 SELECT $1, 'v' || n, 'manual_edit' FROM generate_series(1, $2::int) n`,
			[letter, engine.VERSIONS_MAX - 1]
		);
		expect(await refusal('Two.')).toContain('most it can keep');
	});

	it('stays final beside what an AI wrote, until they use it', async () => {
		await mark(await write('One.'), 'final');
		const theirs = await write('Theirs.', 'ai_revision');
		expect(await stands()).toEqual({ text: 'One.', final: 'One.', was: null });
		await mark(theirs, 'accepted');
		expect(await stands()).toEqual({ text: 'Theirs.', final: null, was: 'One.' });
	});

	it('keeps the final mark once a version was sent', async () => {
		await mark(await write('Sent.'), 'sent');
		await mark(await write('Final.'), 'final');
		await write('Later.');
		expect(await stands()).toEqual({ text: 'Final.', final: 'Final.', was: null });
	});

	it('is final again when the newer version is deleted, but not after "Not final"', async () => {
		const one = await write('One.');
		await mark(one, 'final');
		await removeFrom(await write('Two.'));
		expect(await stands()).toEqual({ text: 'One.', final: 'One.', was: null });

		await mark(one, 'draft');
		await removeFrom(await write('Three.'));
		expect(await stands()).toEqual({ text: 'One.', final: null, was: null });
	});

	it('is not final again while another version came after it', async () => {
		await mark(await write('One.'), 'final');
		await write('Two.');
		await removeFrom(await write('Three.'));
		expect(await stands()).toEqual({ text: 'Two.', final: null, was: 'One.' });
	});

	it('goes back to a final version an AI wrote, which they had marked at once', async () => {
		await write('Mine.');
		await mark(await write('Theirs.', 'agent_revision'), 'final');
		await removeFrom(await write('Edited.'));
		expect(await stands()).toEqual({ text: 'Theirs.', final: 'Theirs.', was: null });
	});

	it('forgets which one was final when another is marked', async () => {
		const one = await write('One.');
		await mark(one, 'final');
		await mark(await write('Two.'), 'final');
		expect(await stands()).toEqual({ text: 'Two.', final: 'Two.', was: null });
		await mark(one, 'final');
		expect(await stands()).toEqual({ text: 'One.', final: 'One.', was: null });
	});

	it('is a draft on an approved request, and final again when that is undone', async () => {
		await mark(await write('One.'), 'final');
		const theirs = await write('Theirs.', 'agent_revision', true);
		expect(await stands()).toEqual({ text: 'Theirs.', final: null, was: 'One.' });
		await marks.unuseVersion(engine.LETTER_VERSIONS, letter, theirs, 'letter');
		expect(await stands()).toEqual({ text: 'One.', final: 'One.', was: null });
	});

	it('is a draft still when a turn that replaced the newer version failed', async () => {
		await mark(await write('One.'), 'final');
		const two = await write('Two.');
		const { trail } = await engine.trimVersionsFrom(engine.LETTER_VERSIONS, letter, two, two);
		expect(await stands()).toEqual({ text: 'One.', final: 'One.', was: null });
		await engine.putVersionsBack(engine.LETTER_VERSIONS, letter, trail);
		expect(await stands()).toEqual({ text: 'Two.', final: null, was: 'One.' });
	});
});
