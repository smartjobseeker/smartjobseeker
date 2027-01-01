/**
 * Marking an application anonymous: the PDFs of its own version that name the
 * applicant are gone when the switch is saved, whether or not new ones print.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
	own: vi.fn(),
	saved: vi.fn(),
	was: vi.fn(),
	stored: vi.fn(),
	remove: vi.fn(),
	print: vi.fn(),
	inTransaction: false
}));

vi.mock('#lib/server/db/index.ts', () => ({
	inDirectTransaction: async (work: () => Promise<unknown>) => {
		mocks.inTransaction = true;
		try {
			return await work();
		} finally {
			mocks.inTransaction = false;
		}
	},
	dbDirect: {
		query: {
			applications: { findFirst: async () => ({ id: 5 }) },
			profile_versions: { findFirst: mocks.own }
		},
		update: () => ({ set: (values: unknown) => ({ where: async () => mocks.saved(values) }) })
	}
}));
vi.mock('../../../../profile/utils', () => ({ getSelectedProfileId: async () => 12 }));
vi.mock('../sent-document.server', () => ({ readSentAs: vi.fn() }));
vi.mock('#lib/server/profile/export-files.ts', () => ({ getLatestExport: vi.fn() }));
vi.mock('#lib/server/profile/generate-version-pdfs.ts', () => ({ generateVersionPdfs: vi.fn() }));
vi.mock('#lib/server/profile/anonymity.ts', () => ({
	holdVersions: vi.fn(),
	isAnonymousVersion: mocks.was
}));
vi.mock('#lib/server/profile/stored-version-pdfs.ts', () => ({
	storedPdfs: mocks.stored,
	removeStoredPdfs: mocks.remove
}));
vi.mock('#lib/server/profile/print-again.ts', () => ({ printAgain: mocks.print }));

import { documentActions } from '../document-actions.server';

const pdfs = [{ slug: 'app-5', template: null, locale: null }];

function mark(anonymous: boolean) {
	const form = new FormData();
	if (anonymous) form.set('anonymous', 'on');
	return documentActions.setAnonymous({
		locals: { user: { id: 'user-1' } },
		cookies: {},
		params: { id: '5' },
		request: { formData: async () => form }
	} as never);
}

beforeEach(() => {
	vi.resetAllMocks();
	mocks.own.mockResolvedValue({ id: 7, slug: 'app-5', toggles: [] });
	mocks.was.mockResolvedValue(false);
	mocks.stored.mockResolvedValue(pdfs);
	mocks.print.mockResolvedValue(true);
});

describe('setAnonymous', () => {
	it('takes the stored PDFs down, then makes them again', async () => {
		expect(await mark(true)).toEqual({ success: true, anonymousSaved: true, pdfError: null });
		expect(mocks.remove).toHaveBeenCalledWith(12, ['app-5']);
		expect(mocks.print).toHaveBeenCalledWith(12, pdfs);
		expect(mocks.remove.mock.invocationCallOrder[0]).toBeLessThan(
			mocks.print.mock.invocationCallOrder[0]
		);
	});

	it('does not save the switch when they cannot be taken down', async () => {
		mocks.remove.mockImplementation(async () => {
			expect(mocks.inTransaction).toBe(true);
			throw new Error('database gone');
		});
		await expect(mark(true)).rejects.toThrow('database gone');
		expect(mocks.print).not.toHaveBeenCalled();
	});

	it('makes the new ones after the switch is saved', async () => {
		mocks.print.mockImplementation(async () => !mocks.inTransaction);
		expect(await mark(true)).toMatchObject({ pdfError: null });
	});

	it('says they are gone when a new one fails', async () => {
		mocks.print.mockResolvedValue(false);
		expect(await mark(true)).toMatchObject({ pdfError: expect.stringContaining('are gone') });
	});

	it('is kept for the version that is still to be made', async () => {
		mocks.own.mockResolvedValue(undefined);
		expect(await mark(true)).toMatchObject({ success: true, pdfError: null });
		expect(mocks.saved).toHaveBeenCalledExactlyOnceWith(
			expect.objectContaining({ anonymous: true })
		);
		expect(mocks.remove).not.toHaveBeenCalled();
		expect(mocks.print).toHaveBeenCalledWith(12, []);
	});

	it('takes nothing down when it was anonymous already, or is no longer', async () => {
		mocks.was.mockResolvedValue(true);
		await mark(true);
		await mark(false);
		expect(mocks.remove).not.toHaveBeenCalled();
		expect(mocks.print).toHaveBeenCalledTimes(2);
	});
});
