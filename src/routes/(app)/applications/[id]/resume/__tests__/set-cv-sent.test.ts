/** The CV an application records is one this profile has: saving it prints it, and so does asking. */
import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
	recorded: vi.fn(),
	template: vi.fn(),
	version: vi.fn(),
	print: vi.fn(),
	saved: vi.fn()
}));

vi.mock('#lib/server/db/index.ts', () => ({
	dbDirect: {
		query: {
			applications: { findFirst: mocks.recorded },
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
vi.mock('#lib/server/profile/resume-templates.ts', () => ({ getResumeTemplate: mocks.template }));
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

const makePdf = () =>
	documentActions.generatePdfs({
		locals: { user: { id: 'user-1' } },
		cookies: {},
		params: { id: '5' }
	} as never);

beforeEach(() => {
	vi.resetAllMocks();
	mocks.recorded.mockResolvedValue({ id: 5 });
});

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

describe('generatePdfs', () => {
	const recorded = {
		cv_version_sent: 'frontend',
		cv_template_sent: 'citrus',
		cv_locale_sent: 'nl'
	};

	it('prints what is recorded', async () => {
		mocks.recorded.mockResolvedValue(recorded);
		mocks.template.mockResolvedValue({ slug: 'citrus' });
		expect(await makePdf()).toEqual({ success: true });
		expect(mocks.print).toHaveBeenCalledWith(12, 'frontend', 'citrus', 'nl');
	});

	it('says to pick another template when that one is gone', async () => {
		mocks.recorded.mockResolvedValue(recorded);
		expect(await makePdf()).toMatchObject({
			status: 400,
			data: { error: expect.stringContaining('another one under Options') }
		});
		expect(mocks.print).not.toHaveBeenCalled();
	});
});
