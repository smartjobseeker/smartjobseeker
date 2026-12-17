/**
 * The store between `request_jobs_upload` and `add_jobs`: an upload is found
 * only under the profile that made it, is spent by its first upload, and
 * goes once it is read or a day old.
 */
import { mkdtemp, readdir, rm, utimes } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';

const ID = '0f8fad5b-d9cb-469f-a165-70867728950e';
const OTHER = '7c9e6679-7425-40de-944b-e07fc1f90ae7';
const bytes = (text: string) => new TextEncoder().encode(text);

let root: string;
let store: typeof import('../job-uploads');

beforeAll(async () => {
	root = await mkdtemp(join(tmpdir(), 'job-uploads-'));
	vi.spyOn(process, 'cwd').mockReturnValue(root);
	vi.resetModules();
	store = await import('../job-uploads');
});

afterAll(async () => {
	vi.restoreAllMocks();
	await rm(root, { recursive: true, force: true });
});

describe('job uploads', () => {
	it('gives the file back to the profile that uploaded it, with its extension', async () => {
		await store.storeJobUpload(12, ID, 'Assignments.XLSX', bytes('sheet'));
		const upload = await store.readJobUpload(12, ID);
		expect(upload?.filename).toBe('upload.xlsx');
		expect(new TextDecoder().decode(upload?.bytes)).toBe('sheet');
	});

	it('names nothing for another profile, even one whose id starts the same', async () => {
		expect(await store.readJobUpload(1, ID)).toBeNull();
		expect(await store.readJobUpload(13, ID)).toBeNull();
	});

	it('refuses a second upload under the same id', async () => {
		await expect(store.storeJobUpload(12, ID, 'again.csv', bytes('x'))).rejects.toMatchObject({
			code: 'EEXIST'
		});
	});

	it('is gone once dropped', async () => {
		await store.dropJobUpload(12, ID);
		expect(await store.readJobUpload(12, ID)).toBeNull();
	});

	it('refuses an id that is not a uuid, and keeps an odd extension out of the name', async () => {
		await expect(store.storeJobUpload(12, '../x', 'a.csv', bytes('x'))).rejects.toThrow();
		expect(await store.readJobUpload(12, '../../etc/passwd')).toBeNull();
		await store.storeJobUpload(12, OTHER, 'mail.e/ml', bytes('x'));
		expect((await store.readJobUpload(12, OTHER))?.filename).toBe('upload');
		await store.dropJobUpload(12, OTHER);
	});

	it('sweeps an upload nobody read within a day', async () => {
		await store.storeJobUpload(12, ID, 'old.csv', bytes('x'));
		const dir = join(root, 'uploads', 'job-imports');
		const [name] = await readdir(dir);
		const twoDaysAgo = new Date(Date.now() - 2 * 24 * 60 * 60 * 1000);
		await utimes(join(dir, name), twoDaysAgo, twoDaysAgo);

		await store.storeJobUpload(12, OTHER, 'new.csv', bytes('y'));
		expect(await store.readJobUpload(12, ID)).toBeNull();
		expect(await store.readJobUpload(12, OTHER)).not.toBeNull();
	});
});
