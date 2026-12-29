/** The CV an application records is one this profile has: saving it prints it. */
import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({ version: vi.fn(), print: vi.fn(), saved: vi.fn() }));

vi.mock('#lib/server/db/index.ts', () => ({
	dbDirect: {
		query: {
			applications: { findFirst: async () => ({ id: 5 }) },
			profile_versions: { findFirst: mocks.version }
		},
		update: () => ({
			set: (values: unknown) => {
				mocks.saved(values);
				return { where: async () => {} };
			}
		})
	}
}));
vi.mock('../../../../profile/utils', () => ({ getSelectedProfileId: async () => 12 }));
vi.mock('../sent-document.server', () => ({
	readSentAs: () => ({ template: null, locale: null })
}));
vi.mock('#lib/server/profile/export-files.ts', () => ({ getLatestExport: async () => null }));
vi.mock('#lib/server/profile/generate-version-pdfs.ts', () => ({
	generateVersionPdfs: mocks.print
}));
vi.mock('#lib/server/profile/anonymity.ts', () => ({}));
vi.mock('#lib/server/profile/stored-version-pdfs.ts', () => ({}));
vi.mock('#lib/server/profile/print-again.ts', () => ({}));

import { documentActions } from '../document-actions.server';

function send(slug: string) {
	const form = new FormData();
	form.set('version_slug', slug);
	return documentActions.setCvSent({
		locals: { user: { id: 'user-1' } },
		cookies: {},
		params: { id: '5' },
		request: { formData: async () => form }
	} as never);
}

const clear = () =>
	documentActions.clearCvSent({
		locals: { user: { id: 'user-1' } },
		cookies: {},
		params: { id: '5' }
	} as never);

beforeEach(() => vi.resetAllMocks());

describe('setCvSent', () => {
	it('records and prints a version of this profile', async () => {
		mocks.version.mockResolvedValue({ id: 7 });
		expect(await send('frontend')).toMatchObject({ success: true });
		expect(mocks.print).toHaveBeenCalledOnce();
	});

	it('refuses one it does not have, and prints nothing', async () => {
		expect(await send('made-up')).toMatchObject({ status: 400 });
		expect(mocks.saved).not.toHaveBeenCalled();
		expect(mocks.print).not.toHaveBeenCalled();
	});

	it('still records that none was sent', async () => {
		expect(await send('')).toMatchObject({ success: true });
		expect(mocks.print).not.toHaveBeenCalled();
	});
});

describe('clearCvSent', () => {
	it('clears the record', async () => {
		expect(await clear()).toMatchObject({ success: true });
		expect(mocks.saved).toHaveBeenCalledWith(expect.objectContaining({ cv_type_sent: null }));
	});

	it('leaves it when the job has a version of its own', async () => {
		mocks.version.mockResolvedValue({ id: 7 });
		expect(await clear()).toMatchObject({ status: 400 });
		expect(mocks.saved).not.toHaveBeenCalled();
	});
});
