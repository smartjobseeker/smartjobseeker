/**
 * Tests for the library version editor's `update` and `delete` actions.
 *
 * The subject is one property: a version's slug is a *reference*, not a label.
 * `applications.cv_version_sent` stores a slug and item `tags` name one, and
 * neither is a foreign key — so renaming or deleting a version has to carry
 * them by hand. The tailored path (`promoteToLibrary`, and discarding a draft)
 * has always done this; the library editor did not, and nothing failed when it
 * didn't: the tag stayed on the item, still looking right, while the item
 * stopped printing on the document it named.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';

const mockVersionFindFirst = vi.fn();
const mockProfileFindFirst = vi.fn();
const mockGetSelectedProfileId = vi.fn();
const mockRetagVersionSlug = vi.fn();
const mockGenerateVersionPdfs = vi.fn();
const mockChargeCredits = vi.fn();

/** Every `update(table).set(values)` the action performs, in order. */
const updates: { table: unknown; values: Record<string, unknown> }[] = [];
const mockUpdate = vi.fn((table: unknown) => ({
	set: (values: Record<string, unknown>) => {
		updates.push({ table, values });
		return { where: vi.fn().mockResolvedValue(undefined) };
	}
}));

const deletes: unknown[] = [];
const mockDelete = vi.fn((table: unknown) => {
	deletes.push(table);
	return { where: vi.fn().mockResolvedValue(undefined) };
});

let inTransaction = false;
vi.mock('#lib/server/db/index.ts', () => ({
	dbDirect: {
		query: {
			profile_versions: {
				findFirst: (...a: unknown[]) => mockVersionFindFirst(...a),
				findMany: vi.fn().mockResolvedValue([])
			},
			profiles: { findFirst: (...a: unknown[]) => mockProfileFindFirst(...a) }
		},
		update: (table: unknown) => mockUpdate(table),
		delete: (table: unknown) => mockDelete(table),
		insert: vi.fn(() => ({ values: vi.fn().mockResolvedValue(undefined) }))
	},
	inDirectTransaction: async (work: () => Promise<unknown>) => {
		const outer = inTransaction;
		inTransaction = true;
		try {
			return await work();
		} finally {
			inTransaction = outer;
		}
	},
	queryRaw: vi.fn().mockResolvedValue([]),
	sql: Object.assign(vi.fn(), { raw: vi.fn() })
}));

vi.mock('drizzle-orm', () => ({
	eq: vi.fn((c: unknown, v: unknown) => ({ c, v })),
	and: vi.fn((...a: unknown[]) => a),
	ne: vi.fn((c: unknown, v: unknown) => ({ c, v })),
	or: vi.fn((...a: unknown[]) => a),
	asc: vi.fn((c: unknown) => c),
	isNull: vi.fn((c: unknown) => c),
	// The shared version rules compare slugs without case (versions.ts).
	sql: vi.fn((strings: TemplateStringsArray, ...values: unknown[]) => ({ strings, values }))
}));

vi.mock('#lib/server/db/schema.ts', () => ({
	profile_versions: { __table: 'profile_versions', id: 'pv.id', profile_id: 'pv.profile_id' },
	profile_version_extensions: { __table: 'profile_version_extensions' },
	profiles: { __table: 'profiles', id: 'p.id' },
	applications: {
		__table: 'applications',
		profile_id: 'a.profile_id',
		cv_version_sent: 'a.cv_version_sent'
	}
}));

vi.mock('../../../utils', () => ({
	getSelectedProfileId: (...a: unknown[]) => mockGetSelectedProfileId(...a)
}));

// The load asks which wording the version prints for each field. These tests
// are about the actions, and the schema stand-in above holds only the tables
// they touch, so the wording module (which reads several more) is stood in for.
vi.mock('#lib/server/profile/field-variants.ts', () => ({
	wordingStatesFor: vi.fn().mockResolvedValue([]),
	// What a delete asks: which wordings the versions picked.
	wordingRowsFor: vi.fn().mockResolvedValue([]),
	listFieldVariants: vi.fn().mockResolvedValue([])
}));

vi.mock('#lib/server/profile/generate-version-pdfs.ts', () => ({
	generateVersionPdfs: (...a: unknown[]) => mockGenerateVersionPdfs(...a)
}));

const mockAnonymity = vi.fn();
vi.mock('#lib/server/profile/anonymity.ts', async (original) => ({
	keepsMoreBack: (await original<typeof import('#lib/server/profile/anonymity.ts')>())
		.keepsMoreBack,
	holdVersions: vi.fn(),
	versionAnonymity: (...a: unknown[]) => mockAnonymity(...a),
	anonymousThrough: vi.fn()
}));
const mockStoredPdfs = vi.fn();
const mockRemoveStoredPdfs = vi.fn();
const mockPrintAgain = vi.fn();
vi.mock('#lib/server/profile/stored-version-pdfs.ts', () => ({
	storedPdfs: (...a: unknown[]) => mockStoredPdfs(...a),
	removeStoredPdfs: (...a: unknown[]) => mockRemoveStoredPdfs(...a),
	removeNamedPdfs: vi.fn()
}));
vi.mock('#lib/server/profile/print-again.ts', () => ({
	printAgain: (...a: unknown[]) => mockPrintAgain(...a)
}));

vi.mock('#lib/server/profile/version-tags.ts', () => ({
	retagVersionSlug: (...a: unknown[]) => mockRetagVersionSlug(...a),
	versionDeleteImpact: vi.fn().mockResolvedValue(null)
}));

vi.mock('#lib/server/billing/credits.ts', () => ({
	chargeCredits: (...a: unknown[]) => mockChargeCredits(...a),
	getBalance: async () => ({ available: credits }),
	outOfCreditsMessage: () => 'No credits left.'
}));
let credits = 10;
vi.mock('#lib/resume-contact-fields.ts', async (original) => ({
	...(await original<typeof import('#lib/resume-contact-fields.ts')>()),
	buildToggles: vi.fn(() => [])
}));
vi.mock('#lib/version-overrides.ts', () => ({
	isTailoredSlug: vi.fn(() => false),
	isReservedVersionSlug: vi.fn(() => false)
}));

import { actions } from '../+page.server';

function tableOf(entry: { table: unknown }): string {
	return (entry.table as { __table: string }).__table;
}

function createEvent(fields: Record<string, string>, id = '7') {
	const fd = new FormData();
	for (const [k, v] of Object.entries(fields)) fd.set(k, v);
	return {
		params: { id },
		locals: { user: { id: 'user-1' } },
		cookies: {} as never,
		request: { formData: async () => fd }
	} as never;
}

describe('library version editor', () => {
	beforeEach(() => {
		vi.clearAllMocks();
		updates.length = 0;
		deletes.length = 0;
		mockGetSelectedProfileId.mockResolvedValue(12);
		mockProfileFindFirst.mockResolvedValue({
			public_resume_version_id: null,
			public_cv_version_id: null
		});
		mockRetagVersionSlug.mockResolvedValue(0);
		mockGenerateVersionPdfs.mockResolvedValue(true);
		credits = 10;
		mockAnonymity.mockReset().mockResolvedValue(new Map());
		mockStoredPdfs.mockResolvedValue([]);
		mockRemoveStoredPdfs.mockResolvedValue(undefined);
		mockPrintAgain.mockResolvedValue(true);
		// Default: the version exists, and no other version claims the new slug.
		// Looked up twice: by the action, and by the shared rule it calls
		// (renameVersion, deleteVersion in $lib/server/profile/versions).
		const version = {
			id: 7,
			profile_id: 12,
			slug: 'frontend',
			name: 'Frontend',
			application_id: null,
			toggles: []
		};
		mockVersionFindFirst.mockResolvedValue(undefined);
		mockVersionFindFirst.mockResolvedValueOnce(version).mockResolvedValueOnce(version);
	});

	describe('update', () => {
		it('carries the sent-record and the item tags when the slug changes', async () => {
			await actions.update(createEvent({ slug: 'frontend-eu', name: 'Frontend EU' }));

			const appUpdate = updates.find((u) => tableOf(u) === 'applications');
			expect(appUpdate?.values).toMatchObject({ cv_version_sent: 'frontend-eu' });
			expect(mockRetagVersionSlug).toHaveBeenCalledWith(12, 'frontend', 'frontend-eu');
		});

		it('leaves both alone when the slug is unchanged', async () => {
			await actions.update(createEvent({ slug: 'frontend', name: 'Renamed only' }));

			expect(updates.some((u) => tableOf(u) === 'applications')).toBe(false);
			expect(mockRetagVersionSlug).not.toHaveBeenCalled();
			// The name still gets written — only the reference-carrying is skipped.
			expect(updates.find((u) => tableOf(u) === 'profile_versions')?.values).toMatchObject({
				slug: 'frontend',
				name: 'Renamed only'
			});
		});

		it('surrounding whitespace is not a rename', async () => {
			await actions.update(createEvent({ slug: '  frontend  ', name: 'Frontend' }));

			expect(mockRetagVersionSlug).not.toHaveBeenCalled();
		});

		it('refuses a slug another version already uses, and writes nothing', async () => {
			mockVersionFindFirst.mockResolvedValueOnce({ id: 9 }); // the clash lookup

			const result = (await actions.update(createEvent({ slug: 'backend', name: 'Frontend' }))) as {
				status: number;
				data: { error: string };
			};

			expect(result.status).toBe(400);
			expect(result.data.error).toContain('backend');
			expect(updates).toHaveLength(0);
			expect(mockRetagVersionSlug).not.toHaveBeenCalled();
		});

		it('checks for a clash when a version gets its first slug, but retags nothing', async () => {
			mockVersionFindFirst.mockReset();
			mockVersionFindFirst.mockResolvedValue(undefined);
			const slugless = {
				id: 7,
				profile_id: 12,
				slug: null,
				name: null,
				application_id: null,
				toggles: []
			};
			mockVersionFindFirst.mockResolvedValueOnce(slugless).mockResolvedValueOnce(slugless);

			await actions.update(createEvent({ slug: 'frontend', name: 'Frontend' }));

			// Three lookups: the version by the action, again by renameVersion, then
			// the clash check.
			expect(mockVersionFindFirst).toHaveBeenCalledTimes(3);
			expect(mockRetagVersionSlug).not.toHaveBeenCalled();
			expect(updates.some((u) => tableOf(u) === 'applications')).toBe(false);
		});
	});

	describe('the credit for the PDFs a save makes', () => {
		const save = () => actions.update(createEvent({ slug: 'frontend', name: 'Frontend' }));

		it('is charged once they are made', async () => {
			await save();
			await vi.waitFor(() => expect(mockChargeCredits).toHaveBeenCalledOnce());
			expect(mockChargeCredits.mock.calls[0].slice(0, 3)).toEqual(['user-1', 1, 'pdf_export']);
			expect(mockChargeCredits.mock.invocationCallOrder[0]).toBeGreaterThan(
				mockGenerateVersionPdfs.mock.invocationCallOrder[0]
			);
		});

		it('is not charged when they fail, and the save stands', async () => {
			const logged = vi.spyOn(console, 'error').mockImplementation(() => {});
			mockGenerateVersionPdfs.mockRejectedValue(new Error('no browser'));
			expect(await save()).toEqual({ success: true, pdfsNotMade: null });
			await vi.waitFor(() => expect(logged).toHaveBeenCalled());
			expect(mockChargeCredits).not.toHaveBeenCalled();
		});

		it('when there is none: the save stands, and says the PDFs were not made', async () => {
			credits = 0;
			expect(await save()).toEqual({ success: true, pdfsNotMade: 'No credits left.' });
			await vi.waitFor(() => expect(mockPrintAgain).toHaveBeenCalled());
			expect(updates.some((u) => tableOf(u) === 'profile_versions')).toBe(true);
			expect(mockGenerateVersionPdfs).not.toHaveBeenCalled();
			expect(mockChargeCredits).not.toHaveBeenCalled();
		});
	});

	describe('a save that changes who a document names', () => {
		const plain = { slug: 'frontend', template: null, locale: null };
		const styled = { slug: 'frontend', template: 'acme', locale: 'nl' };
		const child = { slug: 'frontend-eu', template: null, locale: null };
		/** Whether 7 and 8, built on it, are anonymous before the save and after. */
		const anonymity = (
			before: boolean,
			after: boolean,
			oldSlug = 'frontend',
			hiddenAfter: string[] = []
		) => {
			const state = (anonymous: boolean, slug: string, hidden: string[] = []) =>
				new Map([
					[7, { slug, anonymous, hidden }],
					[8, { slug: 'frontend-eu', anonymous, hidden }],
					[9, { slug: 'backend', anonymous: false, hidden: [] }]
				]);
			mockAnonymity
				.mockResolvedValueOnce(state(before, oldSlug))
				.mockResolvedValueOnce(state(after, 'frontend', hiddenAfter));
			mockStoredPdfs.mockResolvedValue([plain, styled, child]);
		};
		const save = () =>
			actions.update(createEvent({ slug: 'frontend', name: 'Frontend', anonymous: 'on' }));

		it('takes down the PDFs that name them before the save answers, then makes them again', async () => {
			anonymity(false, true);
			await save();
			expect(mockStoredPdfs).toHaveBeenCalledWith(12, ['frontend', 'frontend-eu']);
			expect(mockRemoveStoredPdfs.mock.calls[0][1]).toEqual(
				expect.arrayContaining(['frontend', 'frontend-eu'])
			);
			expect(mockRemoveStoredPdfs.mock.calls[0][1]).not.toContain('backend');
			// What to make again is read off the rows, so before they go.
			expect(mockStoredPdfs.mock.invocationCallOrder[0]).toBeLessThan(
				mockRemoveStoredPdfs.mock.invocationCallOrder[0]
			);
			// The plain pair came with the save.
			await vi.waitFor(() => expect(mockPrintAgain).toHaveBeenCalledWith(12, [styled, child]));
		});

		it('does not save the switch when they cannot be taken down', async () => {
			anonymity(false, true);
			mockRemoveStoredPdfs.mockImplementation(async () => {
				expect(inTransaction).toBe(true);
				throw new Error('database gone');
			});
			await expect(save()).rejects.toThrow('database gone');
			expect(mockGenerateVersionPdfs).not.toHaveBeenCalled();
		});

		it('takes down the ones under the slug it had before, too', async () => {
			anonymity(false, true, 'old-name');
			await save();
			expect(mockRemoveStoredPdfs.mock.calls[0][1]).toContain('old-name');
		});

		it('makes the ones under its old slug again under the new one', async () => {
			credits = 0;
			anonymity(false, true, 'old-name');
			const old = { ...styled, slug: 'old-name' };
			mockStoredPdfs.mockResolvedValue([{ ...plain, slug: 'old-name' }, old, child]);
			expect(await save()).toEqual({ success: true, pdfsNotMade: null });
			expect(mockStoredPdfs).toHaveBeenCalledWith(12, ['old-name', 'frontend', 'frontend-eu']);
			await vi.waitFor(() =>
				expect(mockPrintAgain).toHaveBeenCalledWith(12, [plain, styled, child])
			);
		});

		it('does all of it without a credit', async () => {
			credits = 0;
			anonymity(false, true);
			expect(await save()).toEqual({ success: true, pdfsNotMade: null });
			expect(mockRemoveStoredPdfs.mock.calls[0][1]).toContain('frontend');
			await vi.waitFor(() =>
				expect(mockPrintAgain).toHaveBeenCalledWith(12, [plain, styled, child])
			);
			expect(mockChargeCredits).not.toHaveBeenCalled();
		});

		it('makes the others when the plain pair fails', async () => {
			vi.spyOn(console, 'error').mockImplementation(() => {});
			mockGenerateVersionPdfs.mockRejectedValue(new Error('no browser'));
			anonymity(false, true);
			await save();
			await vi.waitFor(() =>
				expect(mockPrintAgain).toHaveBeenCalledWith(12, [plain, styled, child])
			);
		});

		it('takes nothing down when it names them again', async () => {
			anonymity(true, false);
			await save();
			expect(mockRemoveStoredPdfs).toHaveBeenCalledWith(12, []);
			await vi.waitFor(() => expect(mockPrintAgain).toHaveBeenCalledWith(12, [styled, child]));
		});

		it('takes down the ones that show a detail it hides now, and makes them again', async () => {
			credits = 0;
			anonymity(false, false, 'frontend', ['hide:phone']);
			await save();
			expect(mockRemoveStoredPdfs.mock.calls[0][1]).toEqual(
				expect.arrayContaining(['frontend', 'frontend-eu'])
			);
			await vi.waitFor(() =>
				expect(mockPrintAgain).toHaveBeenCalledWith(12, [plain, styled, child])
			);
		});

		it('leaves the stored PDFs alone when nothing changed', async () => {
			anonymity(true, true);
			await save();
			expect(mockStoredPdfs).toHaveBeenCalledWith(12, []);
			expect(mockRemoveStoredPdfs).toHaveBeenCalledWith(12, []);
		});
	});

	describe('delete', () => {
		async function runDelete() {
			try {
				await actions.delete(createEvent({}));
			} catch (e) {
				// The action ends in a redirect, which throws by design.
				return e;
			}
		}

		it('retires the slug on item tags, keeping items tagged for it alone off', async () => {
			await runDelete();

			// No version chosen to move them to: null, which retagVersionSlug reads
			// as off every document rather than on every version.
			expect(mockRetagVersionSlug).toHaveBeenCalledWith(12, 'frontend', null, null);
		});

		it('keeps the record of having sent it', async () => {
			await runDelete();

			// Deleting a library document does not un-send it. A tailored draft is
			// cleared on delete because it belonged to one application and was
			// never sent; this may have gone to many, and nulling the column would
			// erase a true statement on every one of them.
			expect(updates.some((u) => tableOf(u) === 'applications')).toBe(false);
		});
	});
});
