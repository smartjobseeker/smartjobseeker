import { describe, expect, test, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/svelte';
import type { DocumentForJobProps } from './document-for-job';

vi.mock('$app/forms', () => ({ enhance: () => ({ destroy: () => {} }) }));

const { default: DocumentForJob } = await import('./DocumentForJob.svelte');

/**
 * What the first section leads with. Mounted through the card, so that the
 * choice the parts share is the real one.
 */
const TAILORED = { id: 9, slug: 'app-25', name: 'Code Reviewer', baseSlug: 'backend' };

function mount(over: Partial<DocumentForJobProps> = {}) {
	return render(DocumentForJob, {
		app: { cv_type_sent: null, cv_version_sent: null },
		versions: [
			{ slug: 'frontend', name: 'Frontend Engineer' },
			{ slug: 'backend', name: 'Backend Engineer' }
		],
		tailored: null,
		profileMovedOn: false,
		decisions: [],
		gaps: [],
		items: [],
		wordings: [],
		coverage: {},
		creditedNotNamed: [],
		exclusions: {},
		outOfReach: {},
		heldBackParents: {},
		defaultBase: { resume: 'backend', cv: '' },
		profileSlug: 'alex',
		hasJob: true,
		...over
	});
}

const picker = () => screen.queryByLabelText<HTMLSelectElement>('Version to send');
const useGeneral = () => screen.getByRole('button', { name: 'Use a general version' });

describe('what the sending section leads with', () => {
	test('the offer to tailor, when nothing is made or chosen', () => {
		mount();
		expect(screen.getByRole('button', { name: 'Tailor a resume for this job' })).toBeTruthy();
		expect(picker()).toBeNull();
	});

	test('the tailored version once there is one, not the general ones', () => {
		mount({ tailored: TAILORED });
		expect(screen.getByRole('button', { name: 'Use this one' })).toBeTruthy();
		expect(screen.queryByRole('button', { name: 'Tailor a resume for this job' })).toBeNull();
		expect(picker()).toBeNull();
	});

	test('the general versions a click away, on the one usually sent', async () => {
		mount({ tailored: TAILORED });
		await fireEvent.click(useGeneral());
		expect(picker()?.value).toBe('backend');

		// Cancelled and opened again, it is on the same one, not on none.
		await fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
		expect(picker()).toBeNull();
		await fireEvent.click(useGeneral());
		expect(picker()?.value).toBe('backend');
	});

	test('the picker, with no job to tailor against', () => {
		mount({ hasJob: false });
		expect(picker()).not.toBeNull();
	});

	test('the record, with the tailored version as the alternative', () => {
		mount({
			tailored: TAILORED,
			app: { cv_type_sent: 'resume', cv_version_sent: 'backend' }
		});
		expect(screen.getByRole('button', { name: 'Use this one instead' })).toBeTruthy();
		expect(screen.queryByRole('button', { name: 'Use a general version' })).toBeNull();
	});

	test('a record can be cleared only when nothing is tailored', () => {
		const app = { cv_type_sent: 'resume', cv_version_sent: 'backend' };
		const { unmount } = mount({ app });
		expect(screen.getByRole('button', { name: 'Clear this record' })).toBeTruthy();
		unmount();
		mount({ app, tailored: TAILORED });
		expect(screen.queryByRole('button', { name: 'Clear this record' })).toBeNull();
	});
});
