/**
 * What the library's PDF buttons cost: one credit, and only for files that were
 * made. A render can fail for reasons that are ours, and used to be paid for.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
	generate: vi.fn(),
	charge: vi.fn(),
	complete: vi.fn(),
	available: 10,
	requireCredits: vi.fn(),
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
vi.mock('#lib/server/billing/credits.ts', () => ({
	chargeCredits: mocks.charge,
	getBalance: async () => ({ available: mocks.available }),
	outOfCreditsMessage: () => 'No credits left.'
}));
vi.mock('#lib/server/billing/require-credits.ts', () => ({
	requireCredits: mocks.requireCredits
}));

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
	mocks.available = 10;
});

describe('generating a version’s PDFs', () => {
	const generate = () => actions.generateExports(event({ slug: 'frontend' }));

	it('costs a credit once they are made', async () => {
		expect(await generate()).toMatchObject({ success: true, generatedSlug: 'frontend' });
		expect(mocks.charge).toHaveBeenCalledExactlyOnceWith('user-1', 1, 'pdf_export', 'PDF export');
		expect(mocks.charge.mock.invocationCallOrder[0]).toBeGreaterThan(
			mocks.generate.mock.invocationCallOrder[0]
		);
	});

	it('costs nothing when it fails, and says so', async () => {
		mocks.generate.mockRejectedValue(new Error('no browser'));
		expect(await generate()).toMatchObject({
			status: 500,
			data: { error: expect.stringContaining('no credit was used') }
		});
		expect(mocks.charge).not.toHaveBeenCalled();
	});

	it('costs nothing when the profile has no page to print', async () => {
		mocks.generate.mockResolvedValue(false);
		expect(await generate()).toMatchObject({ status: 400 });
		expect(mocks.charge).not.toHaveBeenCalled();
	});

	it('does not start without a credit to pay for it', async () => {
		mocks.requireCredits.mockRejectedValue(new Error('no credits'));
		await expect(generate()).rejects.toThrow('no credits');
		expect(mocks.generate).not.toHaveBeenCalled();
	});

	it('succeeds when only the charge fails: the files are there', async () => {
		mocks.charge.mockRejectedValue(new Error('database gone'));
		expect(await generate()).toMatchObject({ success: true });
	});
});

describe('creating a version', () => {
	const create = () => actions.create(event({ name: 'Frontend' }));

	it('takes down PDFs that name the applicant under its slug, in the same step', async () => {
		mocks.removeNamed.mockImplementation(async () => expect(mocks.inTransaction).toBe(true));
		await create();
		expect(mocks.removeNamed).toHaveBeenCalledExactlyOnceWith(12);
	});

	it('costs a credit once its PDFs are made', async () => {
		expect(await create()).toEqual({ success: true, pdfsNotMade: null });
		await vi.waitFor(() => expect(mocks.charge).toHaveBeenCalledOnce());
	});

	it('costs nothing when they fail', async () => {
		mocks.generate.mockRejectedValue(new Error('no browser'));
		expect(await create()).toEqual({ success: true, pdfsNotMade: null });
		await vi.waitFor(() => expect(console.error).toHaveBeenCalled());
		expect(mocks.charge).not.toHaveBeenCalled();
	});

	it('works without a credit, and says the PDFs were not made', async () => {
		mocks.available = 0;
		expect(await create()).toEqual({ success: true, pdfsNotMade: 'No credits left.' });
		expect(mocks.generate).not.toHaveBeenCalled();
		expect(mocks.charge).not.toHaveBeenCalled();
	});
});

describe('generating the complete profile', () => {
	const generate = () => actions.generateComplete(event({}));

	it('makes both files', async () => {
		expect(await generate()).toMatchObject({ success: true });
		expect(mocks.complete).toHaveBeenCalledOnce();
	});

	it('says so on the page when it fails', async () => {
		mocks.complete.mockRejectedValue(new Error('page answered 500'));
		expect(await generate()).toMatchObject({
			status: 500,
			data: { error: expect.stringContaining("couldn't be made") }
		});
	});
});
