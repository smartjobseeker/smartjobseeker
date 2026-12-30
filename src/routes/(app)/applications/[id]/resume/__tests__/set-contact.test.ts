/**
 * Showing or hiding a contact detail for one job, and the PDFs made after it.
 * Taking the old ones down is setContactForApplication's (tailor-version-db.test.ts).
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
	setContact: vi.fn(),
	generate: vi.fn(),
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
	mocks.setContact.mockResolvedValue({ versionSlug: 'app-5', created: false, takenDown: [] });
	mocks.generate.mockResolvedValue(undefined);
	mocks.print.mockResolvedValue(true);
});

describe('setContact', () => {
	it('makes every PDF again that was taken down', async () => {
		mocks.setContact.mockResolvedValue({ versionSlug: 'app-5', created: false, takenDown: pdfs });
		expect(await set('phone', false)).toEqual({ success: true });
		expect(mocks.setContact).toHaveBeenCalledWith({
			profileId: 12,
			applicationId: 5,
			baseSlug: 'backend',
			key: 'phone',
			on: false
		});
		expect(mocks.print).toHaveBeenCalledWith(12, pdfs);
	});

	it('makes the one that goes out, stored before or not', async () => {
		await set('phone', true);
		await vi.waitFor(() =>
			expect(mocks.generate).toHaveBeenCalledWith(12, 'app-5', 'citrus', 'nl')
		);
	});

	it('records the version it had to make as the one that goes out', async () => {
		await set('phone', false);
		expect(mocks.recorded).not.toHaveBeenCalled();

		mocks.setContact.mockResolvedValue({ versionSlug: 'app-5', created: true, takenDown: [] });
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
		expect(mocks.print).not.toHaveBeenCalled();
		expect(mocks.generate).not.toHaveBeenCalled();
	});
});
