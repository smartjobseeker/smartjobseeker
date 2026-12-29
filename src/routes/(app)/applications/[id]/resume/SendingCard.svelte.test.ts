import { describe, expect, test, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/svelte';
import type { ItemGroup } from '#lib/tailoring.ts';
import type { DocumentForJobProps } from './document-for-job';

vi.mock('$app/forms', () => ({ enhance: () => ({ destroy: () => {} }) }));
// The form for a word keeps itself in view, which jsdom cannot measure.
vi.stubGlobal(
	'ResizeObserver',
	class {
		observe() {}
		unobserve() {}
		disconnect() {}
	}
);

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
		items: [],
		wordings: [],
		coverage: {},
		creditedNotNamed: [],
		outOfReach: {},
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

describe('the contents', () => {
	const sent = { cv_type_sent: 'resume', cv_version_sent: 'app-25' };
	const SKILLS: ItemGroup = {
		key: 'tech_skill_category:4',
		section: 'skills',
		entityType: 'tech_skill_category',
		entityId: 4,
		title: 'Backend',
		subtitle: null,
		on: true,
		rows: [
			{
				entityType: 'tech_skill',
				entityId: 40,
				label: 'Sentry',
				on: true,
				reason: '',
				source: 'base',
				score: null
			},
			{
				entityType: 'tech_skill',
				entityId: 41,
				label: 'Kafka',
				on: false,
				reason: '',
				source: 'base',
				score: null
			}
		]
	};
	const credit = (skill: string, from: string | null = null) => ({
		skill,
		from,
		categoryId: 4,
		anchorSkillId: from ? 40 : null
	});

	test('are one list, with nothing to switch between', () => {
		mount({ tailored: TAILORED, app: sent, items: [SKILLS] });
		expect(screen.queryAllByRole('tab')).toHaveLength(0);
		expect(screen.getByText(/1 of 2 items print/)).toBeTruthy();
		expect(screen.queryByRole('heading', { name: 'Check against the job' })).toBeNull();
	});

	test('offer the words of the job they have under another name', async () => {
		const { container } = mount({
			tailored: TAILORED,
			app: sent,
			items: [SKILLS],
			creditedNotNamed: [credit('Monitoring', 'Sentry'), credit('Testing')]
		});
		await fireEvent.click(screen.getByRole('button', { name: 'Add Monitoring' }));

		const form = container.querySelector('form[action="?/addSkillWord"]');
		const value = (name: string) =>
			form?.querySelector<HTMLInputElement | HTMLSelectElement>(`[name="${name}"]`)?.value;
		expect(value('name')).toBe('Monitoring');
		expect(value('category_id')).toBe('4');
		expect(form?.textContent).toContain('You have it as Sentry.');
		// Only what prints is a place to put it next to.
		expect(form?.textContent).not.toContain('Kafka');
	});

	test('do not offer a word that is already on it', () => {
		mount({
			tailored: TAILORED,
			app: sent,
			items: [SKILLS],
			creditedNotNamed: [credit('Monitoring', 'Sentry'), credit('Testing')],
			jobWords: [
				{
					id: 1,
					name: 'monitoring',
					reason: null,
					categoryId: 4,
					beforeSkillId: null,
					group: 'Backend'
				}
			]
		});
		expect(screen.queryByRole('button', { name: 'Add Monitoring' })).toBeNull();
		expect(screen.getByRole('button', { name: 'Add Testing' })).toBeTruthy();
	});

	test('regenerate on the version it was built on, without asking which', () => {
		const { container } = mount({ tailored: TAILORED, app: sent, items: [SKILLS] });
		const form = container.querySelector('form[action="?/tailorVersion"]');
		expect(form?.querySelector('select')).toBeNull();
		expect(form?.querySelector<HTMLInputElement>('[name="base_slug"]')?.value).toBe('backend');
	});

	test('mark regenerating as due once the profile changed', () => {
		const { unmount } = mount({ tailored: TAILORED, app: sent, items: [SKILLS] });
		expect(screen.getByRole('button', { name: 'Tailor again' })).toBeTruthy();
		unmount();

		mount({ tailored: TAILORED, app: sent, items: [SKILLS], profileMovedOn: true });
		const button = screen.getByRole('button', { name: 'Out of date: tailor again' });
		expect(button.closest('form')?.getAttribute('action')).toBe('?/tailorVersion');
		expect(button.title).toContain('Your profile changed');
		expect(screen.queryByRole('button', { name: 'Tailor again' })).toBeNull();
	});

	test('say when the last run fell short, and nothing when it did not', () => {
		const run = { ranker: 'semantic', targetPages: 2, pages: 2 };
		const { unmount } = mount({ tailored: TAILORED, app: sent, items: [SKILLS], lastRun: run });
		expect(screen.queryByText(/pages\. Fitting/)).toBeNull();
		expect(screen.queryByText(/rougher than usual/)).toBeNull();
		unmount();

		mount({
			tailored: TAILORED,
			app: sent,
			items: [SKILLS],
			lastRun: { ...run, ranker: 'lexical', pages: 3 }
		});
		expect(screen.getByText(/This is 3 pages\. Fitting it on 2/)).toBeTruthy();
		expect(screen.getByText(/rougher than usual/)).toBeTruthy();
	});
});
