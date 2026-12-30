/**
 * Showing or hiding a contact detail for one job. A PDF stored before a detail
 * was hidden still shows it, so none may be left behind.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
	setContact: vi.fn(),
	generate: vi.fn(),
	stored: vi.fn(),
	remove: vi.fn(),
	print: vi.fn(),
	recorded: vi.fn()
}));

vi.mock('#lib/server/db/index.ts', () => ({
	dbDirect: {
		query: {
			applications: {
				findFirst: async () => ({ cv_template_sent: 'citrus', cv_locale_sent: 'nl' })
			}
		},
		update: () => ({
			set: (values: unknown) => ({ where: async () => void mocks.recorded(values) })
		})
	}
}));
vi.mock('../../../../profile/utils', () => ({ getSelectedProfileId: async () => 12 }));
vi.mock('#lib/server/profile/tailor-version.ts', () => ({
	setContactForApplication: mocks.setContact
}));
vi.mock('#lib/server/profile/tailoring-run.ts', () => ({ startTailoringRun: vi.fn() }));
vi.mock('#lib/server/profile/field-variants.ts', () => ({ wordingStatesFor: vi.fn() }));
vi.mock('#lib/server/profile/resume-templates.ts', () => ({
	getResumeTemplatesForProfile: vi.fn()
}));
vi.mock('#lib/server/profile/anonymity-check.ts', () => ({ checkStoredPdf: vi.fn() }));
vi.mock('#lib/server/profile/generate-version-pdfs.ts', () => ({
	generateVersionPdfs: mocks.generate
}));
vi.mock('#lib/server/profile/stored-version-pdfs.ts', () => ({
	storedPdfs: mocks.stored,
	removeStoredPdfs: mocks.remove
}));
vi.mock('#lib/server/profile/print-again.ts', () => ({ printAgain: mocks.print }));

import { tailoringActions } from '../tailoring-actions.server';

const pdfs = [
	{ slug: 'app-5', template: null, locale: null },
	{ slug: 'app-5', template: 'citrus', locale: 'nl' }
];

function set(contact: string, on: boolean, user: unknown = { id: 'user-1' }) {
	const form = new FormData();
	form.set('contact', contact);
	form.set('on', on ? '1' : '0');
	form.set('doc_type', 'cv');
	form.set('base_slug', 'backend');
	return tailoringActions.setContact({
		locals: { user },
		cookies: {},
		params: { id: '5' },
		request: { formData: async () => form }
	} as never);
}

beforeEach(() => {
	vi.resetAllMocks();
	mocks.setContact.mockResolvedValue({ versionSlug: 'app-5', created: false });
	mocks.generate.mockResolvedValue(undefined);
	mocks.stored.mockResolvedValue(pdfs);
	mocks.print.mockResolvedValue(true);
	mocks.remove.mockResolvedValue(undefined);
});

describe('setContact', () => {
	it('makes every stored PDF again when a detail is hidden', async () => {
		expect(await set('phone', false)).toEqual({ success: true });
		expect(mocks.setContact).toHaveBeenCalledWith({
			profileId: 12,
			applicationId: 5,
			baseSlug: 'backend',
			key: 'phone',
			on: false
		});
		await vi.waitFor(() => expect(mocks.print).toHaveBeenCalledWith(12, pdfs));
		expect(mocks.stored).toHaveBeenCalledWith(12, ['app-5']);
		expect(mocks.remove).not.toHaveBeenCalled();
	});

	it('takes them all down when one of them could not be made', async () => {
		mocks.print.mockResolvedValue(false);
		await set('phone', false);
		await vi.waitFor(() => expect(mocks.remove).toHaveBeenCalledWith(12, ['app-5']));
	});

	it('makes only the one that goes out when a detail is shown', async () => {
		await set('phone', true);
		await vi.waitFor(() =>
			expect(mocks.generate).toHaveBeenCalledWith(12, 'app-5', 'citrus', 'nl')
		);
		expect(mocks.stored).not.toHaveBeenCalled();
	});

	it('records the version it had to make as the one that goes out', async () => {
		await set('phone', false);
		expect(mocks.recorded).not.toHaveBeenCalled();

		mocks.setContact.mockResolvedValue({ versionSlug: 'app-5', created: true });
		await set('phone', false);
		expect(mocks.recorded).toHaveBeenCalledExactlyOnceWith(
			expect.objectContaining({ cv_version_sent: 'app-5', cv_type_sent: 'cv' })
		);
	});

	it('touches no PDF when nothing was saved', async () => {
		expect(await set('phone', false, null)).toMatchObject({ status: 401 });
		mocks.setContact.mockRejectedValue(new Error('Contact detail not found'));
		expect(await set('shoe size', false)).toMatchObject({
			status: 400,
			data: { error: 'Contact detail not found' }
		});
		expect(mocks.stored).not.toHaveBeenCalled();
		expect(mocks.generate).not.toHaveBeenCalled();
	});
});
