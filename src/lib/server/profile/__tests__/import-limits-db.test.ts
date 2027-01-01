/**
 * What only a real database shows about imports and stored files: two creates
 * at once against one plan limit, the bytes of a file whose row was rolled
 * back, whose upload a file id names, and which exports go. A scratch database
 * built from the migrations, like public-access-db.test.ts beside this.
 *
 * Skipped without SJS_POSTGRES_URL_HOST.
 */
import { error } from '@sveltejs/kit';
import { drizzle } from 'drizzle-orm/node-postgres';
import { migrate } from 'drizzle-orm/node-postgres/migrator';
import { mkdtemp, readdir, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import pg from 'pg';
import { afterAll, beforeAll, expect, it, vi } from 'vitest';
import { describeDb, openScratch, urlFor } from '#lib/test-utils/scratch-db.ts';

vi.unmock('#lib/server/db/index.ts');
vi.unmock('#lib/tools/get-env.ts');

const SCRATCH = 'sjs_test_import_limits';
const LIMIT = 2;

// The reaper resolves its folder from the real working directory, which this
// test stays out of: what it would remove is noted instead.
const unlinked: string[] = [];
vi.mock('#lib/server/uploads/index.ts', async (original) => ({
	...(await original<typeof import('#lib/server/uploads/index.ts')>()),
	deleteUpload: async (path: string) => void unlinked.push(path)
}));

// The guard cloud has: count, and refuse past the plan's number.
vi.mock('#lib/server/billing/require-profile-quota.ts', () => ({
	requireProfileQuota: async (userId: string, incoming: number) => {
		const { dbDirect, sql } = await import('#lib/server/db/index.ts');
		const { rows } = await dbDirect.execute(
			sql`SELECT count(*)::int AS n FROM profiles WHERE user_id = ${userId}`
		);
		if ((rows[0].n as number) + incoming > LIMIT) error(403, 'Profile limit reached');
	}
}));

describeDb('import limits', () => {
	let admin: pg.Client;
	let client: pg.Client;
	let dir: string;
	let app: typeof import('#lib/server/db/index.ts');
	let files: typeof import('#lib/server/files.ts');
	let quota: typeof import('../quota');
	let exports: typeof import('../exports');
	let source: typeof import('#lib/server/resume/source-cv.ts');

	const onDisk = () => readdir(join(dir, 'uploads', 'files')).catch(() => [] as string[]);
	const count = async (query: string) =>
		(await client.query(`SELECT count(*)::int AS n FROM ${query}`)).rows[0].n as number;

	beforeAll(async () => {
		admin = await openScratch(SCRATCH);
		client = new pg.Client({ connectionString: urlFor(SCRATCH) });
		await client.connect();
		await migrate(drizzle(client), {
			migrationsFolder: resolve(import.meta.dirname, '../../../../../drizzle')
		});
		await client.query(
			`INSERT INTO users (id, email, is_approved) VALUES
				('alex', 'alex@example.com', true), ('robin', 'robin@example.com', true)`
		);
		process.env.SJS_POSTGRES_URL_HOST = urlFor(SCRATCH);
		process.env.SJS_POSTGRES_URL_DOCKER = urlFor(SCRATCH);
		process.env.SJS_DATABASE_URL = urlFor(SCRATCH);
		// The file store and the reaper sit under the working directory, read at import.
		dir = await mkdtemp(join(tmpdir(), 'sjs-import-limits-'));
		const cwd = vi.spyOn(process, 'cwd').mockReturnValue(dir);
		files = await import('#lib/server/files.ts');
		app = await import('#lib/server/db/index.ts');
		quota = await import('../quota');
		exports = await import('../exports');
		source = await import('#lib/server/resume/source-cv.ts');
		cwd.mockRestore();
	}, 120_000);

	afterAll(async () => {
		if (app) await Promise.all([app.db.$client.end(), app.dbDirect.$client.end()]);
		await client?.end();
		await admin?.query(`DROP DATABASE IF EXISTS ${SCRATCH} WITH (FORCE)`);
		await admin?.end();
		if (dir) await rm(dir, { recursive: true, force: true });
	});

	const create = (userId: string) =>
		quota.withinProfileLimit(userId, async () => {
			// Long enough for the others to have counted, if nothing held them.
			await new Promise((resolve) => setTimeout(resolve, 50));
			await app.dbDirect.execute(
				app.sql`INSERT INTO profiles (user_id, title) VALUES (${userId}, 'Data Engineer')`
			);
		});

	it('holds the profile limit when several are made at once', async () => {
		const results = await Promise.allSettled([1, 2, 3, 4].map(() => create('alex')));
		expect(results.filter((r) => r.status === 'fulfilled')).toHaveLength(LIMIT);
		expect(await count(`profiles WHERE user_id = 'alex'`)).toBe(LIMIT);
		// Each account has its own.
		await create('robin');
		expect(await count(`profiles WHERE user_id = 'robin'`)).toBe(1);
	});

	it('leaves no bytes of a file stored in a transaction that failed', async () => {
		const store = () => files.uploadFile({ filename: 'a.png', buffer: Buffer.from('x') });
		await expect(
			app.inDirectTransaction(async () => {
				await store();
				expect(await onDisk()).toHaveLength(1);
				throw new Error('a later statement');
			})
		).rejects.toThrow('a later statement');
		expect(await onDisk()).toEqual([]);
		expect(await count('files')).toBe(0);

		const kept = await app.inDirectTransaction(store);
		expect(await onDisk()).toEqual([kept.filename_disk]);
		await files.deleteFile(kept.id);
	});

	it('knows a CV this user uploaded, until something uses it', async () => {
		const alex = { id: 'alex', email: 'alex@example.com' };
		const robin = { id: 'robin', email: 'robin@example.com' };
		const upload = (title: string) =>
			files.uploadFile({ filename: 'cv.pdf', buffer: Buffer.from('%PDF'), title });
		const cv = await upload(source.cvUploadTitle(alex));
		const other = await upload('A picture');

		expect(await source.ownUploadedCv(cv.id, alex)).toBe(cv.id);
		expect(await source.ownUploadedCv(cv.id, robin)).toBeUndefined();
		expect(await source.ownUploadedCv(other.id, alex)).toBeUndefined();
		expect(
			await source.ownUploadedCv('00000000-0000-4000-8000-000000000000', alex)
		).toBeUndefined();
		expect(await source.ownUploadedCv("' OR true --", alex)).toBeUndefined();
		expect(await source.ownUploadedCv(null, alex)).toBeUndefined();

		await client.query(`UPDATE profiles SET source_cv = $1 WHERE user_id = 'robin'`, [cv.id]);
		expect(await source.ownUploadedCv(cv.id, alex)).toBeUndefined();
	});

	it('keeps the newest data exports of a profile, and leaves the rest alone', async () => {
		const [{ id: profileId }, { id: otherId }] = (
			await client.query(`SELECT id FROM profiles WHERE user_id = 'alex' ORDER BY id`)
		).rows as { id: number }[];
		const make = (profile: number, exportType: 'structured_data' | 'cv', name: string) =>
			exports.createProfileExport({
				profileId: profile,
				fileBuffer: Buffer.from(name),
				filename: `${name}.json`,
				fileType: 'json',
				exportType
			});
		await make(profileId, 'cv', 'a printed CV');
		await make(otherId, 'structured_data', 'another profile');
		const made: number[] = [];
		for (let i = 0; i < exports.KEPT_DATA_EXPORTS + 2; i++) {
			made.push(await make(profileId, 'structured_data', `export ${i}`));
		}

		const oldest = (
			await client.query(
				`SELECT f.filename_disk FROM files f JOIN profile_exports e ON e.file_id = f.id
				  WHERE e.id = ANY($1)`,
				[made.slice(0, 2)]
			)
		).rows.map((r) => `files/${r.filename_disk}`);
		unlinked.length = 0;
		await exports.dropOlderDataExports(profileId);

		const { rows } = await client.query(
			`SELECT id FROM profile_exports WHERE profile_id = $1 AND export_type = 'structured_data' ORDER BY id`,
			[profileId]
		);
		expect(rows.map((r) => r.id)).toEqual(made.slice(2));
		expect(await count('profile_exports')).toBe(exports.KEPT_DATA_EXPORTS + 2);
		expect(unlinked.sort()).toEqual(oldest.sort());
	});

	it('keeps the newest prints of each document apart', async () => {
		const [{ id: profileId }] = (
			await client.query(`SELECT id FROM profiles WHERE user_id = 'alex' ORDER BY id`)
		).rows as { id: number }[];
		const plain = { profileId, exportType: 'cv', exportFormat: 'frontend' } as const;
		const [{ id: otherId }] = (
			await client.query(`SELECT id FROM profiles WHERE user_id = 'robin' ORDER BY id`)
		).rows as { id: number }[];
		const print = (over: Partial<Parameters<typeof exports.createProfileExport>[0]> = {}) =>
			exports.createProfileExport({
				...plain,
				fileBuffer: Buffer.from('%PDF'),
				filename: 'cv.pdf',
				fileType: 'pdf',
				...over
			});
		const other = [
			await print({ template: 'acme' }),
			await print({ locale: 'nl' }),
			await print({ exportType: 'resume' }),
			await print({ exportFormat: 'backend' }),
			await print({ fileType: 'json' }),
			await print({ profileId: otherId })
		];
		const made: number[] = [];
		for (let i = 0; i < exports.KEPT_VERSION_PDFS + 2; i++) made.push(await print());
		other.push(await print({ template: 'acme', locale: 'nl' }));
		unlinked.length = 0;

		await exports.dropOlderVersionPdfs({ ...plain, template: null, locale: null });

		const { rows } = await client.query(
			`SELECT id FROM profile_exports WHERE export_format IN ('frontend', 'backend') ORDER BY id`
		);
		expect(rows.map((r) => r.id)).toEqual([...other, ...made.slice(2)].sort((a, b) => a - b));
		expect(unlinked).toHaveLength(2);
	});
});
