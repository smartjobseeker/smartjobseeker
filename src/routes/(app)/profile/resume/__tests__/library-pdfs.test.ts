/**
 * The library's PDF buttons. PDFs cost nothing, up to a number per account
 * (`pdfLimit`), and a version is saved whether or not its PDFs can be made.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
	generate: vi.fn(),
	complete: vi.fn(),
	limit: vi.fn(),
	removeNamed: vi.fn(),
	inTransaction: false
}));

vi.mock('#lib/server/db/index.ts', () => ({
	inDirectTransaction: async (work: () => Promise<unknown>) => {
		const outer = mocks.inTransaction;
		mocks.inTransaction = true;
		try {
			return await work();
		} finally {
			mocks.inTransaction = outer;
		}
	},
	dbDirect: {
		query: {
			profile_versions: { findFirst: async () => ({ id: 7 }) },
			profiles: { findFirst: async () => ({ slug: 'alex-morgan' }) }
		}
	}
}));
vi.mock('../../utils', () => ({ getSelectedProfileId: async () => 12 }));
vi.mock('#lib/server/profile/generate-version-pdfs.ts', () => ({
	generateVersionPdfs: mocks.generate
}));
vi.mock('#lib/server/profile/anonymity.ts', () => ({ holdVersions: vi.fn() }));
vi.mock('#lib/server/profile/stored-version-pdfs.ts', () => ({
	removeNamedPdfs: mocks.removeNamed
}));
vi.mock('#lib/server/profile/complete-profile.ts', () => ({ loadCompleteProfile: vi.fn() }));
vi.mock('#lib/server/profile/complete-profile-exports.ts', () => ({
	COMPLETE_EXPORT_TYPE: 'complete',
	generateCompleteProfileExports: mocks.complete
}));
vi.mock('#lib/server/profile/resume-templates.ts', () => ({
	getResumeTemplatesForProfile: async () => []
}));
vi.mock('#lib/server/profile/versions.ts', () => ({
	createVersion: async () => ({ id: 7, slug: 'frontend' }),
	VersionError: class extends Error {}
}));
vi.mock('#lib/server/middleware/rate-limit.ts', () => ({ pdfLimit: mocks.limit }));

import { actions } from '../+page.server';

function event(fields: Record<string, string>) {
	const form = new FormData();
	for (const [k, v] of Object.entries(fields)) form.set(k, v);
	return {
		locals: { user: { id: 'user-1' } },
		cookies: {},
		request: { formData: async () => form }
	} as never;
}

beforeEach(() => {
	vi.resetAllMocks();
	vi.spyOn(console, 'error').mockImplementation(() => {});
	mocks.generate.mockResolvedValue(true);
	mocks.limit.mockResolvedValue(null);
});

describe('generating a version’s PDFs', () => {
	const generate = () => actions.generateExports(event({ slug: 'frontend' }));

	it('makes them', async () => {
		expect(await generate()).toMatchObject({ success: true, generatedSlug: 'frontend' });
		expect(mocks.generate).toHaveBeenCalledExactlyOnceWith(12, 'frontend', null, null);
	});

	it('says so when it fails', async () => {
		mocks.generate.mockRejectedValue(new Error('no browser'));
		expect(await generate()).toMatchObject({
			status: 500,
			data: { error: expect.stringContaining("couldn't be made") }
		});
	});

	it('says so when the profile has no page to print', async () => {
		mocks.generate.mockResolvedValue(false);
		expect(await generate()).toMatchObject({ status: 400 });
	});

	it('does not start past the limit', async () => {
		mocks.limit.mockResolvedValue('A lot of PDFs.');
		expect(await generate()).toMatchObject({ status: 429, data: { error: 'A lot of PDFs.' } });
		expect(mocks.limit).toHaveBeenCalledWith('user-1');
		expect(mocks.generate).not.toHaveBeenCalled();
	});
});

describe('creating a version', () => {
	const create = () => actions.create(event({ name: 'Frontend' }));

	it('takes down PDFs that name the applicant under its slug, in the same step', async () => {
		mocks.removeNamed.mockImplementation(async () => expect(mocks.inTransaction).toBe(true));
		await create();
		expect(mocks.removeNamed).toHaveBeenCalledExactlyOnceWith(12);
	});

	it('makes its PDFs', async () => {
		expect(await create()).toEqual({ success: true, pdfsNotMade: null });
		expect(mocks.generate).toHaveBeenCalledExactlyOnceWith(12, 'frontend');
	});

	it('works when they fail', async () => {
		mocks.generate.mockRejectedValue(new Error('no browser'));
		expect(await create()).toEqual({ success: true, pdfsNotMade: null });
		await vi.waitFor(() => expect(console.error).toHaveBeenCalled());
	});

	it('works past the limit, and says the PDFs were not made', async () => {
		mocks.limit.mockResolvedValue('A lot of PDFs.');
		expect(await create()).toEqual({ success: true, pdfsNotMade: 'A lot of PDFs.' });
		expect(mocks.generate).not.toHaveBeenCalled();
	});
});

describe('generating the complete profile', () => {
	const generate = () => actions.generateComplete(event({}));

	it('makes both files', async () => {
		expect(await generate()).toMatchObject({ success: true });
		expect(mocks.complete).toHaveBeenCalledOnce();
	});

	it('makes none past the limit', async () => {
		mocks.limit.mockResolvedValue('A lot of PDFs.');
		expect(await generate()).toMatchObject({ status: 429, data: { error: 'A lot of PDFs.' } });
		expect(mocks.complete).not.toHaveBeenCalled();
	});

	it('says so on the page when it fails', async () => {
		mocks.complete.mockRejectedValue(new Error('page answered 500'));
		expect(await generate()).toMatchObject({
			status: 500,
			data: { error: expect.stringContaining("couldn't be made") }
		});
	});
});
