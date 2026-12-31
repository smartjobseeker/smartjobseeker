/**
 * Which instructions are live, against a real database: not one that was stopped
 * or replaced, and none under "Domains", a topic that is gone.
 *
 * Skipped without SJS_POSTGRES_URL_HOST (`test-utils/scratch-db.ts`).
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { drizzle } from 'drizzle-orm/node-postgres';
import { migrate } from 'drizzle-orm/node-postgres/migrator';
import pg from 'pg';
import { afterAll, beforeAll, expect, it, vi } from 'vitest';
import { describeDb, MIGRATIONS, openScratch, urlFor } from '#lib/test-utils/scratch-db.ts';

vi.unmock('#lib/server/db/index.ts');
vi.unmock('#lib/tools/get-env.ts');

const SCRATCH = 'sjs_test_directives';

describeDb('the instructions of a profile', () => {
	let admin: pg.Client;
	let client: pg.Client;
	let app: typeof import('#lib/server/db/index.ts');
	let directives: typeof import('../directives.ts');

	beforeAll(async () => {
		admin = await openScratch(SCRATCH);
		client = new pg.Client({ connectionString: urlFor(SCRATCH) });
		await client.connect();
		await migrate(drizzle(client), { migrationsFolder: MIGRATIONS });
		await client.query(`
			INSERT INTO users (id, email, is_approved) VALUES ('alex', 'alex@example.com', true);
			INSERT INTO profiles (id, user_id, title) VALUES (101, 'alex', 'A'), (102, 'alex', 'B');
			INSERT INTO profile_directives (id, profile_id, topic, statement, source, superseded_by, retired_at) VALUES
				(3, 101, 'writing_style', 'Short.', '{"type":"ui"}', NULL, NULL),
				(2, 101, 'writing_style', 'Long.', '{"type":"ui"}', 3, NULL),
				(1, 101, 'positioning', 'Lead with Go.', '{"type":"ui"}', NULL, now()),
				(4, 101, 'domains', 'No gambling.', '{"type":"chat"}', NULL, NULL),
				(5, 102, 'positioning', 'Lead with Rust.', '{"type":"ui"}', NULL, NULL);
		`);
		process.env.SJS_POSTGRES_URL_HOST = urlFor(SCRATCH);
		process.env.SJS_POSTGRES_URL_DOCKER = urlFor(SCRATCH);
		process.env.SJS_DATABASE_URL = urlFor(SCRATCH);
		app = await import('#lib/server/db/index.ts');
		directives = await import('../directives.ts');
	}, 120_000);

	afterAll(async () => {
		if (app) await Promise.all([app.db.$client.end(), app.dbDirect.$client.end()]);
		await client?.end();
		await admin?.query(`DROP DATABASE IF EXISTS ${SCRATCH} WITH (FORCE)`);
		await admin?.end();
	});

	it('holds what is live, and after 0183 no "Domains", which stands under Earlier', async () => {
		const live = async () => (await directives.loadDirectives(101)).map((d) => d.statement);
		expect(await live()).toEqual(['Short.', 'No gambling.']);

		await client.query(
			readFileSync(join(MIGRATIONS, '0183_retire_domains_instructions.sql'), 'utf8')
		);
		expect(await live()).toEqual(['Short.']);
		const earlier = await directives.loadDirectiveHistory(101);
		expect(earlier.map((d) => d.statement)).toEqual(['No gambling.', 'Long.', 'Lead with Go.']);
		expect(earlier[0].endedAt).toBeInstanceOf(Date);
		expect((await directives.loadDirectives(102)).map((d) => d.topic)).toEqual(['positioning']);
	});
});
