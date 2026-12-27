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
		requireDocumentQuota: async (_user: string, _bytes: number, documents: number) => {
			if (documents === 0) return;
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

	it('is measured once the store before is done', async () => {
		const { withDocumentRoom } = await import('./room.ts');
		await client.query('DELETE FROM profile_document_projects');
		await client.query(
			`INSERT INTO profile_document_projects (id, profile_id, kind, title, total_bytes)
			 VALUES (900, 101, 'note', 'Note', 0)`
		);
		await client.query('DELETE FROM profile_document_projects WHERE id <> 900');
		const { queryRawDirect, sql } = await import('#lib/server/db/index.ts');
		const seen: number[] = [];
		const grow = () =>
			withDocumentRoom(
				'owner',
				async () => {
					const [{ n }] = await queryRawDirect<{ n: number }>(
						sql`SELECT total_bytes::int AS n FROM profile_document_projects WHERE id = 900`
					);
					seen.push(n);
					return 0;
				},
				0,
				() =>
					queryRawDirect(
						sql`UPDATE profile_document_projects SET total_bytes = total_bytes + 1 WHERE id = 900`
					)
			);
		await Promise.all([grow(), grow(), grow()]);
		expect(seen).toEqual([0, 1, 2]);
	});
});
