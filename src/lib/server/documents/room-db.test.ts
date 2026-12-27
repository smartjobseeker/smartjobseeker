/**
 * Two stores at once cannot both take the last room. It is the lock that
 * decides, so it needs a real database, built from the migrations.
 *
 * Needs SJS_POSTGRES_URL_HOST; skipped without one, like `task-lock-db.test.ts`.
 */
import { drizzle } from 'drizzle-orm/node-postgres';
import { migrate } from 'drizzle-orm/node-postgres/migrator';
import { resolve } from 'node:path';
import pg from 'pg';
import { afterAll, beforeAll, expect, it, vi } from 'vitest';
import { describeDb, openScratch, urlFor } from '#lib/test-utils/scratch-db.ts';

vi.unmock('#lib/server/db/index.ts');
vi.unmock('#lib/tools/get-env.ts');
// A plan that takes one document.
vi.mock('#lib/server/billing/require-document-quota.ts', async () => {
	const { queryRawDirect, sql } = await import('#lib/server/db/index.ts');
	return {
		requireDocumentQuota: async () => {
			const [{ n }] = await queryRawDirect<{ n: number }>(
				sql`SELECT count(*)::int AS n FROM profile_document_projects`
			);
			if (n >= 1) throw new Error('Document limit reached');
		}
	};
});

const SCRATCH = 'sjs_test_document_room';

describeDb('room for documents', () => {
	let admin: pg.Client;
	let client: pg.Client;

	beforeAll(async () => {
		admin = await openScratch(SCRATCH);
		client = new pg.Client({ connectionString: urlFor(SCRATCH) });
		await client.connect();
		await migrate(drizzle(client), {
			migrationsFolder: resolve(import.meta.dirname, '../../../../drizzle')
		});
		await client.query(`
			INSERT INTO users (id, email, is_approved) VALUES ('owner', 'owner@example.com', true);
			INSERT INTO profiles (id, user_id, title) VALUES (101, 'owner', 'Developer');
		`);
		process.env.SJS_POSTGRES_URL_HOST = urlFor(SCRATCH);
		process.env.SJS_POSTGRES_URL_DOCKER = urlFor(SCRATCH);
		process.env.SJS_DATABASE_URL = urlFor(SCRATCH);
	}, 120_000);

	afterAll(async () => {
		await client?.end();
		await admin?.query(`DROP DATABASE IF EXISTS ${SCRATCH} WITH (FORCE)`);
		await admin?.end();
	});

	it('is given to one of several that ask at once', async () => {
		const { withDocumentRoom } = await import('./room.ts');
		const { saveExtractedProject } = await import('./store.ts');
		const { extractNote } = await import('./extract.ts');
		const note = extractNote({ title: 'Note', text: 'What I did there, and what came of it.' });
		const store = () =>
			withDocumentRoom('owner', note.totalBytes, 1, () =>
				saveExtractedProject({ profileId: 101, filename: null, title: 'Note', kind: 'note' }, note)
			);
		const outcomes = await Promise.allSettled([store(), store(), store(), store()]);
		expect(outcomes.filter((o) => o.status === 'fulfilled')).toHaveLength(1);
		const { rows } = await client.query('SELECT count(*)::int AS n FROM profile_document_projects');
		expect(rows[0].n).toBe(1);
	});
});
