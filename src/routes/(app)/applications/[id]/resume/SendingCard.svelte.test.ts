import { describe, expect, test, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/svelte';
import type { ItemGroup } from '#lib/tailoring.ts';
import type { DocumentForJobProps } from './document-for-job';

vi.mock('$app/forms', () => ({ enhance: () => ({ destroy: () => {} }) }));

const { default: DocumentForJob } = await import('./DocumentForJob.svelte');

/**
 * What the first section leads with. Mounted through the card, so that the
 * choice the parts share is the real one.
 */
/** Enough for the contents to be listed. */
const EDUCATION: ItemGroup = {
	key: 'education',
	section: 'education',
	entityType: null,
	entityId: null,
	title: 'Education',
	subtitle: null,
	on: true,
	rows: []
};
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

	test('the general versions a click away, on the one usually sent', async () => {
		mount();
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

	test('only the format to choose, once a version is tailored', async () => {
		const { container } = mount({
			tailored: TAILORED,
			app: { cv_type_sent: 'resume', cv_version_sent: 'app-25' },
			templates: [{ slug: 'citrus', name: 'Citrus' }]
		});
		expect(screen.queryByRole('button', { name: 'Change' })).toBeNull();
		await fireEvent.click(screen.getByRole('button', { name: 'Format' }));

		expect(picker()).toBeNull();
		expect(screen.queryByRole('button', { name: 'Use a general version' })).toBeNull();
		expect(screen.getByLabelText('Template')).toBeTruthy();
		// It is the tailored version that is saved, whatever was picked before.
		const form = container.querySelector('form[action="?/setCvSent"]');
		expect(form?.querySelector<HTMLInputElement>('[name="version_slug"]')?.value).toBe('app-25');
	});

	test('the general versions again, once the tailored one is deleted', async () => {
		const { rerender } = mount({
			tailored: TAILORED,
			app: { cv_type_sent: 'resume', cv_version_sent: 'app-25' }
		});
		await rerender({ tailored: null, app: { cv_type_sent: null, cv_version_sent: null } });
		await fireEvent.click(useGeneral());
		expect(picker()?.value).toBe('backend');
	});

	test('an older record of another version, left as it is', () => {
		mount({
			tailored: TAILORED,
			app: { cv_type_sent: 'resume', cv_version_sent: 'backend' }
		});
		expect(screen.getByText('Backend Engineer', { selector: 'p' })).toBeTruthy();
		expect(screen.queryByRole('button', { name: /^(Format|Change)$/ })).toBeNull();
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

describe('an application read without names', () => {
	const sent = { cv_type_sent: 'resume', cv_version_sent: 'app-25' };
	const box = () => screen.queryByRole('checkbox', { name: /Anonymous application/ });
	const leak = { kind: 'name' as const, term: 'Alex Morgan', context: 'by Alex Morgan, 2024' };

	test('is set at the end of the contents, so not before there are any', () => {
		const { unmount } = mount();
		expect(box()).toBeNull();
		unmount();
		mount({ tailored: TAILORED, app: sent });
		expect(box()).not.toBeNull();
		expect(screen.queryByRole('link', { name: 'See where' })).toBeNull();
	});

	test('says under the switch, and only there, that the PDF is clean', () => {
		const { container } = mount({
			tailored: TAILORED,
			app: { ...sent, anonymous: true },
			anonymousSlugs: ['app-25'],
			anonymityHits: []
		});
		expect(container.querySelector('#anonymous-check')?.textContent).toContain('names you');
		expect(screen.queryByRole('link', { name: 'See where' })).toBeNull();
	});

	test('says where the PDF still names them, and points there from the top', () => {
		const { container } = mount({
			tailored: TAILORED,
			app: { ...sent, anonymous: true },
			anonymousSlugs: ['app-25'],
			anonymityHits: [leak]
		});
		expect(container.querySelector('#anonymous-check')?.textContent).toContain('Alex Morgan');
		expect(screen.getByRole('link', { name: 'See where' }).getAttribute('href')).toBe(
			'#anonymous-check'
		);
	});

	test('warns when what goes out is a general version that prints the name', () => {
		const { container } = mount({
			app: { cv_type_sent: 'resume', cv_version_sent: 'backend', anonymous: true },
			items: [EDUCATION]
		});
		expect(container.querySelector('#anonymous-check')?.textContent).toContain('prints your name');
	});
});
