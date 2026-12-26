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
	hold: vi.fn(),
	versions: new Map<number, { slug: string | null; anonymous: boolean }>(),
	inTransaction: false,
	generate: vi.fn()
}));

vi.mock('#lib/server/db/index.ts', () => {
	const where = (condition: unknown) => {
		mocks.wheres.push(condition);
		return Object.assign(Promise.resolve(mocks.rows), {
			returning: async () => mocks.rows,
			orderBy: async () => mocks.rows
		});
	};
	return {
		inDirectTransaction: async (work: () => unknown) => {
			mocks.inTransaction = true;
			try {
				return await work();
			} finally {
				mocks.inTransaction = false;
			}
		},
		dbDirect: {
			selectDistinct: () => ({ from: () => ({ where }) }),
			select: () => ({ from: () => ({ innerJoin: () => ({ where }) }) }),
			delete: () => {
				mocks.deleted++;
				return { where };
			}
		}
	};
});
vi.mock('#lib/server/files.ts', () => ({ getFile: vi.fn() }));
vi.mock('#lib/server/profile/anonymity.ts', () => ({
	holdVersions: mocks.hold,
	versionAnonymity: async () => mocks.versions
}));
vi.mock('#lib/server/uploads/reap.ts', () => ({ reapFileRefs: mocks.reap }));
vi.mock('#lib/server/profile/generate-version-pdfs.ts', () => ({
	generateVersionPdfs: mocks.generate
}));

import {
	namedPdfs,
	printAgain,
	removeNamedPdfs,
	removeStoredPdfs,
	storedPdfs
} from '../stored-version-pdfs';

const params = (at = 0) => new PgDialect().sqlToQuery(mocks.wheres[at] as SQL).params;

beforeEach(() => {
	vi.resetAllMocks();
	vi.spyOn(console, 'error').mockImplementation(() => {});
	mocks.rows = [];
	mocks.wheres = [];
	mocks.deleted = 0;
	mocks.versions = new Map([
		[1, { slug: 'full-stack', anonymous: true }],
		[2, { slug: 'backend', anonymous: false }]
	]);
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

/** A stored PDF as the query returns it, newest first. */
const stored = (exportId: number, filename: string, over: Record<string, unknown> = {}) => ({
	exportId,
	fileId: `file-${exportId}`,
	exportType: 'resume',
	format: 'full-stack',
	template: null,
	locale: null,
	status: 'published',
	filename,
	...over
});

describe('namedPdfs', () => {
	const found = async () => (await namedPdfs(12)).map(({ exportId, served }) => [exportId, served]);

	it('looks at the anonymous versions only, under every name their PDFs had', async () => {
		await namedPdfs(12);
		expect(params()).toEqual([
			12,
			'pdf',
			'resume',
			'cv',
			'full-stack',
			'Resume (Full Stack)',
			'CV (Full Stack)'
		]);
	});

	it('asks nothing for a profile with no anonymous version', async () => {
		mocks.versions = new Map([[2, { slug: 'backend', anonymous: false }]]);
		mocks.rows = [stored(1, 'Alex Morgan - Resume - backend.pdf', { format: 'backend' })];
		expect(await namedPdfs(12)).toEqual([]);
		expect(mocks.wheres).toEqual([]);
	});

	it('finds the ones made while the version was named, and leaves the anonymous ones', async () => {
		mocks.rows = [
			stored(5, 'Resume - full-stack.pdf'),
			stored(4, 'Alex Morgan - Resume - full-stack.pdf'),
			stored(3, 'CV - full-stack.pdf', { exportType: 'cv' }),
			stored(2, 'Alex Morgan - CV - full-stack.pdf', { exportType: 'cv' })
		];
		expect(await found()).toEqual([
			[4, false],
			[2, false]
		]);
	});

	it('finds one under a name the profile no longer has, or that had none', async () => {
		mocks.rows = [
			stored(2, 'Alexandra Morgan - Resume - full-stack.pdf'),
			stored(1, 'Profile 12 - Resume - full-stack.pdf')
		];
		expect(await found()).toEqual([
			[2, true],
			[1, false]
		]);
	});

	it('says which are served: the newest per document, template and language', async () => {
		mocks.rows = [
			stored(6, 'Alex Morgan - Resume - full-stack.pdf', { status: 'draft' }),
			stored(5, 'Alex Morgan - Resume - full-stack.pdf'),
			stored(4, 'Alex Morgan - Resume - full-stack.pdf'),
			stored(3, 'Alex Morgan - CV - full-stack.pdf', { exportType: 'cv' }),
			stored(2, 'Alex Morgan - Resume - full-stack - acme.pdf', { template: 'acme' }),
			stored(1, 'Alex Morgan - Resume - full-stack - nl.pdf', { locale: 'nl' })
		];
		expect(await found()).toEqual([
			[6, false],
			[5, true],
			[4, false],
			[3, true],
			[2, true],
			[1, true]
		]);
	});

	it('has the older format served only when there is none under the slug', async () => {
		const legacy = { format: 'Resume (Full Stack)' };
		mocks.rows = [
			stored(2, 'Alex Morgan - Resume - full-stack.pdf', legacy),
			stored(1, 'Resume - full-stack.pdf')
		];
		expect(await found()).toEqual([[2, false]]);
		mocks.rows = [stored(2, 'Alex Morgan - Resume - full-stack.pdf', legacy)];
		expect(await found()).toEqual([[2, true]]);
	});
});

describe('removeNamedPdfs', () => {
	it('deletes those and nothing else, while no version can change', async () => {
		mocks.hold.mockImplementation(async () => expect(mocks.inTransaction).toBe(true));
		mocks.reap.mockImplementation(async () => {
			expect(mocks.inTransaction).toBe(true);
			return { filesRetained: 1, failures: [] };
		});
		mocks.rows = [
			stored(3, 'Resume - full-stack.pdf'),
			stored(2, 'Alex Morgan - Resume - full-stack.pdf'),
			stored(1, 'Alex Morgan - Resume - full-stack.pdf')
		];
		const { pdfs, files } = await removeNamedPdfs(12);
		expect(pdfs.map(({ exportId }) => exportId)).toEqual([2, 1]);
		expect(files?.filesRetained).toBe(1);
		expect(mocks.hold).toHaveBeenCalledWith(12, 'update');
		expect(params(1)).toEqual([2, 1]);
		expect(mocks.reap).toHaveBeenCalledWith({ fileIds: ['file-2', 'file-1'], mediaPaths: [] });
	});

	it('deletes nothing when there are none', async () => {
		mocks.rows = [stored(3, 'Resume - full-stack.pdf')];
		expect(await removeNamedPdfs(12)).toEqual({ pdfs: [], files: null });
		expect(mocks.deleted).toBe(0);
		expect(mocks.reap).not.toHaveBeenCalled();
	});

	it('does not hide a failure, so that the rows stay with their files', async () => {
		mocks.rows = [stored(1, 'Alex Morgan - Resume - full-stack.pdf')];
		mocks.reap.mockRejectedValue(new Error('disk'));
		await expect(removeNamedPdfs(12)).rejects.toThrow('disk');
	});
});
