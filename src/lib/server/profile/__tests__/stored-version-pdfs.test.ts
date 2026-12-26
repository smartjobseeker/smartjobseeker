/**
 * The PDFs a version already has. A version made anonymous must not leave one
 * that names the applicant where the PDF routes can still find it.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { PgDialect } from 'drizzle-orm/pg-core';
import type { SQL } from 'drizzle-orm';

const mocks = vi.hoisted(() => ({
	rows: [] as Record<string, unknown>[],
	wheres: [] as unknown[],
	deleted: 0,
	reap: vi.fn(),
	generate: vi.fn()
}));

vi.mock('#lib/server/db/index.ts', () => {
	const where = (condition: unknown) => {
		mocks.wheres.push(condition);
		return Object.assign(Promise.resolve(mocks.rows), { returning: async () => mocks.rows });
	};
	return {
		inDirectTransaction: (work: () => unknown) => work(),
		dbDirect: {
			selectDistinct: () => ({ from: () => ({ where }) }),
			delete: () => {
				mocks.deleted++;
				return { where };
			}
		}
	};
});
vi.mock('#lib/server/files.ts', () => ({ getFile: vi.fn() }));
vi.mock('#lib/server/uploads/reap.ts', () => ({ reapFileRefs: mocks.reap }));
vi.mock('#lib/server/profile/generate-version-pdfs.ts', () => ({
	generateVersionPdfs: mocks.generate
}));

import { printAgain, removeStoredPdfs, storedPdfs } from '../stored-version-pdfs';

const params = () => new PgDialect().sqlToQuery(mocks.wheres[0] as SQL).params;

beforeEach(() => {
	vi.resetAllMocks();
	vi.spyOn(console, 'error').mockImplementation(() => {});
	mocks.rows = [];
	mocks.wheres = [];
	mocks.deleted = 0;
	mocks.reap.mockResolvedValue({ failures: [] });
	mocks.generate.mockResolvedValue(true);
});

describe('removeStoredPdfs', () => {
	it('takes every PDF the routes would serve, the older names included', async () => {
		mocks.rows = [{ fileId: 'file-1' }, { fileId: 'file-2' }];
		await removeStoredPdfs(12, ['full-stack']);
		expect(params()).toEqual([
			12,
			'pdf',
			'resume',
			'cv',
			'full-stack',
			'Resume (Full Stack)',
			'CV (Full Stack)'
		]);
		expect(mocks.reap).toHaveBeenCalledWith({ fileIds: ['file-1', 'file-2'], mediaPaths: [] });
	});

	it('is done once the rows are gone, whatever happens to the files', async () => {
		mocks.rows = [{ fileId: 'file-1' }];
		mocks.reap.mockRejectedValue(new Error('disk'));
		await removeStoredPdfs(12, ['full-stack']);
		expect(console.error).toHaveBeenCalled();
	});

	it('deletes nothing for no versions', async () => {
		await removeStoredPdfs(12, []);
		expect(mocks.deleted).toBe(0);
	});
});

describe('storedPdfs', () => {
	it('names each template and language once, by slug', async () => {
		mocks.rows = [
			{ format: 'full-stack', template: null, locale: null },
			{ format: 'Resume (Full Stack)', template: null, locale: null },
			{ format: 'full-stack', template: 'acme', locale: 'nl' }
		];
		expect(await storedPdfs(12, ['full-stack'])).toEqual([
			{ slug: 'full-stack', template: null, locale: null },
			{ slug: 'full-stack', template: 'acme', locale: 'nl' }
		]);
	});
});

describe('printAgain', () => {
	const pdfs = [
		{ slug: 'full-stack', template: null, locale: null },
		{ slug: 'full-stack', template: 'acme', locale: 'nl' }
	];

	it('goes on after one that fails, and says one did', async () => {
		mocks.generate.mockRejectedValueOnce(new Error('no browser'));
		expect(await printAgain(12, pdfs)).toBe(false);
		expect(mocks.generate).toHaveBeenLastCalledWith(12, 'full-stack', 'acme', 'nl');
	});

	it('is true when all are made', async () => {
		expect(await printAgain(12, pdfs)).toBe(true);
	});
});
