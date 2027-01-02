/**
 * What a duplicate takes along and what it leaves: the parts it is put together
 * from have tests of their own, so this pins what it asks of them.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
	built: {} as Record<string, unknown>,
	settings: {} as Record<string, unknown>,
	/** Rows for each `select`, in the order the copy makes them. */
	reads: [] as unknown[][],
	source: undefined as Record<string, unknown> | undefined,
	updated: [] as { table: unknown; values: Record<string, unknown> }[],
	buildProfileExport: vi.fn(),
	importExportData: vi.fn(),
	importSettings: vi.fn(),
	copyStoriesAndCheatSheets: vi.fn(),
	certificateFilesByName: vi.fn(),
	attachCertificateFile: vi.fn(),
	withinTextBudget: vi.fn(async (..._args: unknown[]) => true),
	withinWriteBudget: vi.fn(async (_userId: string, _kb: number) => true),
	withinProfileLimit: vi.fn((_userId: string, create: () => Promise<unknown>) => create())
}));

vi.mock('#lib/server/db/index.ts', () => {
	const rows = (result: unknown[]) => {
		const chain = {
			from: () => chain,
			where: () => chain,
			orderBy: () => chain,
			then: (resolve: (value: unknown[]) => unknown) => resolve(result)
		};
		return chain;
	};
	return {
		dbDirect: {
			select: () => rows(mocks.reads.shift() ?? []),
			query: { profiles: { findFirst: async () => mocks.source } },
			update: (table: unknown) => ({
				set: (values: Record<string, unknown>) => ({
					where: async () => void mocks.updated.push({ table, values })
				})
			})
		}
	};
});
vi.mock('#lib/server/export/index.ts', () => ({
	buildProfileExport: mocks.buildProfileExport,
	buildSettingsExport: async () => mocks.settings,
	importExportData: mocks.importExportData,
	importSettings: mocks.importSettings
}));
vi.mock('#lib/server/export/entity-map.ts', () => ({ entityMap: () => () => null }));
vi.mock('#lib/server/demo/copy-applications.ts', () => ({
	copyStoriesAndCheatSheets: mocks.copyStoriesAndCheatSheets
}));
vi.mock('#lib/server/files.ts', () => ({ getFile: async (id: string) => Buffer.from(id) }));
vi.mock('#lib/server/profile/certificate-file.ts', () => ({
	certificateFilesByName: mocks.certificateFilesByName,
	attachCertificateFile: mocks.attachCertificateFile,
	matchFilesByName: () => ({ assignments: [{ id: 70, fileId: 'pdf-1' }], leftover: [] })
}));
vi.mock('#lib/server/middleware/write-budget.ts', () => ({
	withinTextBudget: mocks.withinTextBudget,
	withinWriteBudget: mocks.withinWriteBudget,
	WRITE_BUDGET_MESSAGE: 'Too much'
}));
vi.mock('#lib/server/profile/quota.ts', () => ({ withinProfileLimit: mocks.withinProfileLimit }));

import { profiles, search_tasks } from '#lib/server/db/schema.ts';
import { copyName, duplicateProfile } from '../duplicate';

beforeEach(() => {
	vi.clearAllMocks();
	mocks.reads = [];
	mocks.updated = [];
	mocks.source = undefined;
	mocks.settings = {};
	mocks.built = {
		data: { scope: 'profile', profile: { name: 'Alex Morgan', title: 'Developer' } },
		documentFiles: [],
		templateAssets: [],
		libraryFiles: [],
		entityPositions: {}
	};
	mocks.buildProfileExport.mockImplementation(async () => mocks.built);
	mocks.importExportData.mockResolvedValue({ profileId: 42, createdIds: {} });
	mocks.certificateFilesByName.mockResolvedValue(new Map());
});

describe('copyName', () => {
	it('says it is a copy, and fits the column with a number behind it', () => {
		expect(copyName('Alex Morgan')).toBe('Alex Morgan (copy)');
		expect(copyName(null)).toBe('Unnamed Profile (copy)');
		expect(copyName('x'.repeat(255)).length).toBeLessThan(252);
	});
});

describe('duplicateProfile', () => {
	it('makes a new profile of the same account, within its plan', async () => {
		expect(await duplicateProfile(7, 'u1')).toBe(42);
		expect(mocks.withinProfileLimit).toHaveBeenCalledWith('u1', expect.any(Function));
		const [data, userId, options] = mocks.importExportData.mock.calls[0];
		expect(data.profile).toEqual({ name: 'Alex Morgan (copy)', title: 'Developer' });
		expect(userId).toBe('u1');
		expect(options).not.toHaveProperty('overwriteProfileId');
		expect(mocks.copyStoriesAndCheatSheets).toHaveBeenCalledWith(7, 42, expect.any(Function));
	});

	it('brings the files, and counts each that is stored once', async () => {
		const file = (archivePath: string, bytes: number) => ({
			archivePath,
			buffer: Buffer.alloc(bytes)
		});
		Object.assign(mocks.built.data as object, {
			media_library: { items: [{ archivePath: 'originals/1.png' }], renditions: [{ id: 'r1' }] },
			resume_templates: [
				{
					assets: [
						{ archivePath: 'templates/own.png', file_id: 'f1' },
						{ archivePath: 'templates/shared.png', file_id: 'r1', rendition: true }
					]
				}
			]
		});
		mocks.built.libraryFiles = [file('originals/1.png', 100), file('renditions/r1.webp', 10)];
		mocks.built.templateAssets = [file('templates/own.png', 5), file('templates/shared.png', 7)];
		mocks.built.documentFiles = [{ archivePath: 'documents/readme.md', text: '# Readme' }];

		await duplicateProfile(7, 'u1');
		expect(mocks.buildProfileExport).toHaveBeenCalledWith(7, {
			includeMedia: true,
			includeDocuments: true
		});
		const options = mocks.importExportData.mock.calls[0][2];
		expect([...options.libraryFiles.keys()]).toEqual(['originals/1.png']);
		expect([...options.templateAssets.keys()]).toEqual(['templates/own.png']);
		expect(options.documentTexts.get('documents/readme.md')).toBe('# Readme');
		expect(options.storedBytes).toBe(105);
	});

	it('stores a certificate file again instead of sharing it', async () => {
		mocks.certificateFilesByName.mockResolvedValue(new Map([['cka', ['pdf-1']]]));
		mocks.reads = [[], [{ id: 70, name: 'CKA' }], [{ name: 'cka.pdf' }]];
		await duplicateProfile(7, 'u1');
		expect(mocks.attachCertificateFile).toHaveBeenCalledExactlyOnceWith(42, 70, {
			filename: 'cka.pdf',
			bytes: Buffer.from('pdf-1')
		});
	});

	it('counts its text, settings, documents, stories and cheat sheets against the write budget', async () => {
		mocks.built.documentFiles = [{ archivePath: 'documents/readme.md', text: '# Readme' }];
		mocks.settings = { search_tasks: [{ search_term: 'svelte', is_active: true }] };
		mocks.reads = [[{ bytes: '5000' }]];
		await duplicateProfile(7, 'u1');
		expect(mocks.withinTextBudget).toHaveBeenCalledWith(
			'u1',
			{ profile: mocks.built.data, settings: mocks.settings },
			new Map([['documents/readme.md', '# Readme']])
		);
		expect(mocks.withinWriteBudget).toHaveBeenCalledWith('u1', 5);
	});

	it.each(['withinTextBudget', 'withinWriteBudget'] as const)(
		'writes nothing when %s has none left',
		async (budget) => {
			mocks[budget].mockResolvedValueOnce(false);
			await expect(duplicateProfile(7, 'u1')).rejects.toMatchObject({ status: 429 });
			expect(mocks.importExportData).not.toHaveBeenCalled();
		}
	);

	it("starts tailoring from the copy's own version of the same slug", async () => {
		mocks.source = { base_cv_version_id: 3, base_resume_version_id: null };
		mocks.reads = [[], [{ id: 3, slug: 'backend' }], [{ id: 30, slug: 'backend' }]];
		await duplicateProfile(7, 'u1');
		expect(mocks.updated).toContainEqual({
			table: profiles,
			values: { base_cv_version_id: 30, base_resume_version_id: null }
		});
	});

	it('brings the search tasks switched off, and no email digest', async () => {
		mocks.settings = {
			search_tasks: [
				{ search_term: 'svelte', is_active: true },
				{ search_term: 'node', is_active: false }
			]
		};
		await duplicateProfile(7, 'u1');
		const [profileId, userId, settings, options] = mocks.importSettings.mock.calls[0];
		expect([profileId, userId]).toEqual([42, 'u1']);
		expect(settings.search_tasks).toEqual([
			{ search_term: 'svelte', is_active: false },
			{ search_term: 'node', is_active: false }
		]);
		expect(options).toMatchObject({
			applyMatchConfig: true,
			applySalary: true,
			applyDirectives: true,
			applyEmailDigest: false
		});
		// As if by hand, so a recovered login doesn't turn one on.
		expect(mocks.updated).toContainEqual({
			table: search_tasks,
			values: { user_paused_at: expect.any(Date) }
		});
	});
});
