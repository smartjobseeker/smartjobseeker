/**
 * Share links and public pages, against a real database: a scratch one built
 * from the migrations. The unit tests beside this mock the queries, so they
 * hold what is done with a row and not which row was asked for. A lookup that
 * lost its condition would answer with someone else's link, account or
 * version, and every one of them would still pass.
 *
 * Needs a Postgres server it may create a database on, read from
 * SJS_POSTGRES_URL_HOST, like `demo/__tests__/run-cap-db.test.ts`:
 *
 *   SJS_POSTGRES_URL_HOST=postgres://postgres:postgres@localhost:5432/smartjobseeker \
 *     npx vitest run src/lib/server/profile/__tests__/public-access-db.test.ts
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

const SCRATCH = 'sjs_test_public_access';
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

/** Alex and Robin each publish; Sam is suspended, Kim is leaving, Lee waits for approval. */
const ALEX = 101;
const ROBIN = 201;

describeDb('public access', () => {
	let admin: pg.Client;
	let client: pg.Client;
	let app: typeof import('#lib/server/db/index.ts');
	let access: typeof import('../access-control');
	let tokens: typeof import('../../auth/token-validation');

	/** Version ids: both profiles have one called `main`. */
	let alexMain: number;
	let robinMain: number;
	let robinOnly: number;

	const version = async (profileId: number, slug: string) =>
		(
			await client.query(
				`INSERT INTO profile_versions (profile_id, slug, name, status)
				 VALUES ($1, $2::varchar, $2::text, 'published') RETURNING id`,
				[profileId, slug]
			)
		).rows[0].id as number;

	const visits = async () =>
		Object.fromEntries(
			(await client.query('SELECT name, visit_count FROM profile_tokens')).rows.map((r) => [
				r.name,
				r.visit_count
			])
		);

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
			`INSERT INTO users (id, email, is_approved, suspended_at, deletion_requested_at) VALUES
				('alex', 'alex@example.com', true, NULL, NULL),
				('sam', 'sam@example.com', true, now(), NULL),
				('kim', 'kim@example.com', true, NULL, now()),
				('lee', 'lee@example.com', false, NULL, NULL),
				('robin', 'robin@example.com', true, NULL, NULL)`
		);
		await client.query(
			`INSERT INTO profiles (id, user_id, title) VALUES
				($1, 'alex', 'Backend Developer'), ($2, 'robin', 'Data Engineer')`,
			[ALEX, ROBIN]
		);
		alexMain = await version(ALEX, 'main');
		robinMain = await version(ROBIN, 'main');
		robinOnly = await version(ROBIN, 'short');
		const { hashToken } = await import('../../auth/token-generator');
		for (const [name, versionId] of [
			['alex-link', alexMain],
			['robin-link', robinMain]
		] as const) {
			await client.query(
				`INSERT INTO profile_tokens (token, token_hash, profile_version, name)
				 VALUES ($1::varchar, $2, $3, $1::varchar)`,
				[name, hashToken(name), versionId]
			);
		}

		// The app's db module reads these when it is first imported.
		process.env.SJS_POSTGRES_URL_HOST = urlFor(SCRATCH);
		process.env.SJS_POSTGRES_URL_DOCKER = urlFor(SCRATCH);
		process.env.SJS_DATABASE_URL = urlFor(SCRATCH);
		app = await import('#lib/server/db/index.ts');
		access = await import('../access-control');
		tokens = await import('../../auth/token-validation');
	}, 120_000);

	afterAll(async () => {
		// The app's pools first, or dropping the database kills their connections under them.
		if (app) await Promise.all([app.db.$client.end(), app.dbDirect.$client.end()]);
		await client?.end();
		await admin?.query(`DROP DATABASE IF EXISTS ${SCRATCH} WITH (FORCE)`);
		await admin?.end();
	});

	it('opens with a link only the profile and version it was made for', async () => {
		expect(await tokens.validateToken('alex-link', ALEX)).toMatchObject({
			valid: true,
			profileVersionId: alexMain
		});
		expect(await tokens.validateToken('robin-link', ROBIN)).toMatchObject({
			valid: true,
			profileVersionId: robinMain
		});
		expect((await tokens.validateToken('alex-link', ROBIN)).valid).toBe(false);
		expect((await tokens.validateToken('robin-link', ALEX)).valid).toBe(false);
	});

	it('refuses a link nobody made, on every profile', async () => {
		for (const profileId of [ALEX, ROBIN]) {
			expect((await tokens.validateToken('made-up', profileId)).valid).toBe(false);
		}
	});

	it('counts a visit on the link that was opened and on no other', async () => {
		await tokens.incrementTokenVisit((await tokens.validateToken('robin-link', ROBIN)).tokenId!);
		expect(await visits()).toEqual({ 'alex-link': 0, 'robin-link': 1 });
	});

	it('closes the public pages of the account that is shut out, and no other', async () => {
		const closed: Record<string, boolean> = {};
		for (const id of ['alex', 'robin', 'sam', 'kim', 'lee', 'nobody']) {
			closed[id] = await access.publicPagesClosed(id);
		}
		expect(closed).toEqual({
			alex: false,
			robin: false,
			sam: true,
			kim: true,
			lee: true,
			nobody: true
		});
	});

	it('finds a version by its name within the profile only', async () => {
		expect(await access.getVersionIdBySlug(ALEX, 'main')).toBe(alexMain);
		expect(await access.getVersionIdBySlug(ROBIN, 'main')).toBe(robinMain);
		expect(await access.getVersionIdBySlug(ALEX, 'short')).toBeNull();
	});

	it('names a version by its id', async () => {
		expect(await access.getVersionSlugById(robinOnly)).toBe('short');
		expect(await access.getVersionSlugById(alexMain)).toBe('main');
		expect(await access.getVersionSlugById(-1)).toBeNull();
	});
});
