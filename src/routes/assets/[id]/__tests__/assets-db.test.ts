/**
 * Whose pictures `/assets/<id>` still serves, where the answer is in the query:
 * against a scratch database built from the migrations. Skipped without
 * SJS_POSTGRES_URL_HOST (test-utils/scratch-db.ts).
 */
import { drizzle } from 'drizzle-orm/node-postgres';
import { migrate } from 'drizzle-orm/node-postgres/migrator';
import pg from 'pg';
import { afterAll, beforeAll, expect, it, vi } from 'vitest';
import { describeDb, MIGRATIONS, openScratch, urlFor } from '#lib/test-utils/scratch-db.ts';

vi.unmock('#lib/server/db/index.ts');
vi.unmock('#lib/tools/get-env.ts');
vi.mock('fs/promises', () => ({ readFile: async () => Buffer.from('png') }));

const SCRATCH = 'sjs_test_assets';
const ALEX = '3f4a9c02-1b7e-4d51-9c8a-2e6f70b1d4aa';
const SAM = '3f4a9c02-1b7e-4d51-9c8a-2e6f70b1d4ab';

describeDb('a picture of a theme', () => {
	let admin: pg.Client;
	let client: pg.Client;
	let GET: typeof import('../+server.ts').GET;

	beforeAll(async () => {
		admin = await openScratch(SCRATCH);
		client = new pg.Client({ connectionString: urlFor(SCRATCH) });
		await client.connect();
		await migrate(drizzle(client), { migrationsFolder: MIGRATIONS });
		process.env.SJS_POSTGRES_URL_HOST = urlFor(SCRATCH);
		process.env.SJS_POSTGRES_URL_DOCKER = urlFor(SCRATCH);
		process.env.SJS_DATABASE_URL = urlFor(SCRATCH);
		({ GET } = await import('../+server.ts'));
		await client.query(`
			INSERT INTO users (id, email, is_approved) VALUES
				('alex', 'alex@example.com', true), ('sam', 'sam@example.com', true);
			INSERT INTO profiles (id, user_id, title) VALUES (1, 'alex', 'Dev'), (2, 'sam', 'Dev');
			INSERT INTO files (id, storage, filename_disk, filename_download, type) VALUES
				('${ALEX}', 'local', 'a.png', 'a.png', 'image/png'),
				('${SAM}', 'local', 's.png', 's.png', 'image/png');
			INSERT INTO presentation_templates (id, profile_id, name, slug) VALUES
				(1, 1, 'A', 'a'), (2, 2, 'S', 's');
			INSERT INTO presentation_template_assets (template_id, key, file_id) VALUES
				(1, 'logo', '${ALEX}'), (2, 'logo', '${SAM}');
		`);
	}, 120_000);

	afterAll(async () => {
		await client?.end();
		await admin?.query(`DROP DATABASE IF EXISTS ${SCRATCH} WITH (FORCE)`);
		await admin?.end();
	});

	const status = async (id: string) => {
		try {
			return (await (GET as (event: unknown) => Promise<Response>)({ params: { id } })).status;
		} catch (refused) {
			return (refused as { status: number }).status;
		}
	};

	// SEC-117
	it('goes with the account it is of, and stays for everybody else', async () => {
		expect([await status(ALEX), await status(SAM)]).toEqual([200, 200]);
		await client.query(`UPDATE users SET suspended_at = now() WHERE id = 'alex'`);
		expect([await status(ALEX), await status(SAM)]).toEqual([404, 200]);
	});

	it('stays when somebody else uses the same one', async () => {
		await client.query(
			`INSERT INTO presentation_template_assets (template_id, key, file_id) VALUES (2, 'hero', '${ALEX}')`
		);
		expect(await status(ALEX)).toBe(200);
	});
});
