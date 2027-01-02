import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/svelte';
import type { WordingState } from '#lib/field-variants.ts';
import type { ItemGroup } from '#lib/tailoring.ts';
import { exportKey } from '#lib/utils/profile-doc-url.ts';
import type { DocumentForJobProps } from './document-for-job';

/** What each form does when it is submitted, as `use:enhance` is given it. */
type Submit = (event: object) => (answer: { result: object }) => Promise<void>;
const submits = new Map<HTMLFormElement | null, Submit>();
vi.mock('$app/forms', () => ({
	enhance: (form: HTMLFormElement, submit: Submit) => {
		submits.set(form, submit);
		return { destroy: () => {} };
	},
	applyAction: async () => {}
}));
// The form for a word keeps itself in view, which jsdom cannot measure.
vi.stubGlobal(
	'ResizeObserver',
	class {
		observe() {}
		unobserve() {}
		disconnect() {}
	}
);

const invalidateAll = vi.hoisted(() => vi.fn(async () => {}));
vi.mock('$app/navigation', () => ({ invalidateAll, refreshAll: async () => {} }));
vi.mock('$app/state', () => ({ page: { url: new URL('http://localhost/') } }));

const { default: DocumentForJob } = await import('./DocumentForJob.svelte');

/**
 * What the page shows in each state. Mounted whole, so that the choice the
 * parts share is the real one.
 */
/** One skill group, and the document that prints it. */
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
const DOCUMENT = {
	type: 'resume',
	template: null,
	versionId: null,
	locale: 'en',
	profile: {
		id: 1,
		name: 'Alex Morgan',
		work_experiences: [],
		educations: [],
		languages: [],
		certificates: [],
		references: [],
		side_projects: [],
		highlights: [],
		profile_versions: [],
		tech_skill_categories: [
			{
				id: 4,
				name: 'Backend',
				tech_skills: [
					{ id: 40, name: 'Sentry' },
					{ id: 41, name: 'Kafka' }
				]
			}
		]
	}
} as unknown as NonNullable<DocumentForJobProps['document']>;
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
const options = () => screen.getByRole('button', { name: 'Options' });
const useGeneral = () => screen.getByRole('button', { name: 'Use a general version' });

describe('what the page leads with', () => {
	test('the offer to tailor, when nothing is made or chosen', () => {
		mount();
		expect(screen.getByRole('button', { name: 'Tailor a resume for this job' })).toBeTruthy();
		expect(picker()).toBeNull();
	});

	test('the general versions a click away, each sent by a click on it', async () => {
		mount();
		await fireEvent.click(useGeneral());
		const version = screen.getByRole<HTMLButtonElement>('button', { name: 'Backend Engineer' });
		expect([version.type, version.name, version.value]).toEqual([
			'submit',
			'version_slug',
			'backend'
		]);
		expect(version.closest('form')?.getAttribute('action')).toBe('?/setCvSent');

		// A second click closes it.
		await fireEvent.click(useGeneral());
		expect(screen.queryByRole('button', { name: 'Backend Engineer' })).toBeNull();
	});

	test('the plain document among them only where it can be sent', async () => {
		const { unmount } = mount();
		await fireEvent.click(useGeneral());
		expect(screen.queryByRole('button', { name: /Your plain resume/ })).toBeNull();
		unmount();
		mount({ defaultBase: { resume: '', cv: '' } });
		await fireEvent.click(useGeneral());
		expect(screen.getByRole('button', { name: /Your plain resume/ })).toBeTruthy();
	});

	test('the picker, with no job to tailor against', () => {
		mount({ hasJob: false });
		expect(picker()).not.toBeNull();
	});

	test('is titled after the document it is about', () => {
		const { unmount } = mount();
		expect(screen.getByRole('heading', { name: 'Tailor your resume' })).toBeTruthy();
		unmount();
		mount({ app: { cv_type_sent: 'cv', cv_version_sent: 'backend' } });
		expect(screen.getByRole('heading', { name: 'Tailor your CV' })).toBeTruthy();
	});

	test('the tailored version, with how it goes out behind Options', async () => {
		const { container } = mount({
			tailored: TAILORED,
			app: { cv_type_sent: 'resume', cv_version_sent: 'app-25' },
			templates: [{ slug: 'citrus', name: 'Citrus' }]
		});
		expect(screen.getByRole('heading', { name: /Code Reviewer · tailored/ })).toBeTruthy();
		expect(screen.getByRole('link', { name: 'Open' })).toBeTruthy();
		expect(picker()).toBeNull();
		expect(screen.queryByText('Backend Engineer')).toBeNull();

		const template = () => screen.queryByLabelText<HTMLSelectElement>('Template');
		await fireEvent.click(options());
		await fireEvent.change(template()!, { target: { value: 'citrus' } });
		// How it goes out, not which: that is chosen on the page itself.
		expect(picker()).toBeNull();
		const form = container.querySelector<HTMLFormElement>('form[action="?/setCvSent"]');
		const sent = new FormData(form!);
		expect([sent.get('version_slug'), sent.get('template')]).toEqual(['app-25', 'citrus']);

		// Closed without saving, it opens on what goes out, not on the last look.
		await fireEvent.click(options());
		expect(template()).toBeNull();
		await fireEvent.click(options());
		expect(template()?.value).toBe('default');
	});

	test('a general version instead of the tailored one, in the same template', async () => {
		mount({
			tailored: TAILORED,
			app: { cv_type_sent: 'resume', cv_version_sent: 'app-25', cv_template_sent: 'citrus' },
			templates: [{ slug: 'citrus', name: 'Citrus' }]
		});
		await fireEvent.click(useGeneral());
		const form = screen.getByRole('button', { name: 'Backend Engineer' }).closest('form');
		expect(new FormData(form!).get('template')).toBe('citrus');
	});

	test('goes out as recorded, whatever the options were left on', async () => {
		mount({
			app: { cv_type_sent: 'resume', cv_version_sent: 'frontend' },
			items: [SKILLS],
			document: DOCUMENT
		});
		await fireEvent.click(options());
		await fireEvent.click(screen.getByRole('button', { name: 'CV' }));

		const edit = document.querySelector<HTMLFormElement>('form[action="?/setItemState"]');
		expect(new FormData(edit!).get('doc_type')).toBe('resume');
		await fireEvent.click(screen.getByRole('button', { name: 'Use another version' }));
		const form = screen.getByRole('button', { name: 'Backend Engineer' }).closest('form');
		expect(new FormData(form!).get('cv_type_sent')).toBe('resume');
	});

	test('a version deleted after it was sent, by name and without a document', () => {
		mount({ app: { cv_type_sent: 'resume', cv_version_sent: 'old-one' } });
		expect(screen.getByRole('heading', { name: /old-one/ })).toBeTruthy();
		expect(screen.getByText(/deleted since, so it can't be shown/)).toBeTruthy();
	});

	test('says which text stays in its own language, when that is being changed', async () => {
		mount({
			tailored: TAILORED,
			app: { cv_type_sent: 'resume', cv_version_sent: 'app-25' },
			wordings: [
				{
					key: 'profile:1:title',
					label: 'Professional Title',
					context: null,
					options: [{ id: 5, onlyHere: true, languages: ['en', 'de'] }],
					pickedId: 5
				} as unknown as WordingState
			],
			availableLocales: [
				{ code: 'en', label: 'English', nativeLabel: 'English' },
				{ code: 'nl', label: 'Dutch', nativeLabel: 'Nederlands' },
				{ code: 'de', label: 'German', nativeLabel: 'Deutsch' }
			]
		});
		await fireEvent.click(options());
		expect(screen.queryByText(/won't be translated/)).toBeNull();
		await fireEvent.change(screen.getByLabelText('Language'), { target: { value: 'nl' } });
		expect(screen.getByText(/won't be translated: Professional Title/)).toBeTruthy();
		await fireEvent.change(screen.getByLabelText('Language'), { target: { value: 'de' } });
		expect(screen.queryByText(/won't be translated/)).toBeNull();
	});

	test('a general version that goes out instead, and the way back', () => {
		const { container } = mount({
			tailored: TAILORED,
			app: { cv_type_sent: 'resume', cv_version_sent: 'backend' },
			items: [SKILLS],
			document: DOCUMENT
		});
		expect(screen.getByRole('heading', { name: /Backend Engineer · general/ })).toBeTruthy();
		// Shown, not changed: that would change the tailored version instead.
		expect(screen.getByText('Alex Morgan')).toBeTruthy();
		expect(screen.queryByRole('button', { name: /^(Hide|Show) / })).toBeNull();
		expect(screen.queryByRole('button', { name: 'Tailor again' })).toBeNull();

		const back = screen.getByRole('button', { name: 'Back to the tailored resume' });
		const form = back.closest('form');
		expect(form?.getAttribute('action')).toBe('?/setCvSent');
		expect(new FormData(form!).get('version_slug')).toBe('app-25');
		expect(container.querySelectorAll('form[action="?/setCvSent"]')).toHaveLength(1);
	});

	test('a general version to tailor, when nothing is tailored yet', () => {
		mount({
			app: { cv_type_sent: 'resume', cv_version_sent: 'frontend' },
			items: [SKILLS],
			document: DOCUMENT
		});
		expect(screen.getByRole('button', { name: 'Hide Sentry' })).toBeTruthy();
		const form = screen.getByRole('button', { name: 'Tailor it for this job' }).closest('form');
		expect(new FormData(form!).get('base_slug')).toBe('frontend');
	});

	test('a tailored version nothing records yet, with its options open', () => {
		const { container } = mount({ tailored: TAILORED });
		const form = container.querySelector<HTMLFormElement>('form[action="?/setCvSent"]');
		expect(new FormData(form!).get('version_slug')).toBe('app-25');
	});

	test('the general versions again, once the tailored one is deleted', async () => {
		const { rerender } = mount({
			tailored: TAILORED,
			app: { cv_type_sent: 'resume', cv_version_sent: 'app-25' }
		});
		await rerender({ tailored: null, app: { cv_type_sent: null, cv_version_sent: null } });
		await fireEvent.click(useGeneral());
		expect(screen.getByRole('button', { name: 'Backend Engineer' })).toBeTruthy();
	});

	test('a record can be cleared only when nothing is tailored', async () => {
		const app = { cv_type_sent: 'resume', cv_version_sent: 'backend' };
		const { unmount } = mount({ app });
		await fireEvent.click(options());
		expect(screen.getByRole('button', { name: 'Clear this record' })).toBeTruthy();
		unmount();
		mount({ app, tailored: TAILORED });
		await fireEvent.click(options());
		expect(screen.queryByRole('button', { name: 'Clear this record' })).toBeNull();
		expect(screen.getByRole('button', { name: 'Delete the tailored version' })).toBeTruthy();
	});
});

describe('a save that did not work', () => {
	const OWN = { tailored: TAILORED, app: { cv_type_sent: 'resume', cv_version_sent: 'app-25' } };
	const GENERAL = { app: { cv_type_sent: 'resume', cv_version_sent: 'backend' } };
	const button = (name: string | RegExp) => screen.getByRole('button', { name });
	/** Submits the form of this button, and answers it. */
	async function answer(name: string | RegExp, result: object) {
		const form = button(name).closest('form');
		await submits.get(form)!({ formData: new FormData(form!) })({ result });
	}
	const refused = { type: 'failure', status: 400, data: { error: 'Not now.' } };

	test.each<[string, Partial<DocumentForJobProps>, string[], string | RegExp]>([
		['how it goes out', OWN, ['Options'], /^Save/],
		['keeping it as a general version', OWN, ['Options'], 'Keep as a general version'],
		['deleting it', OWN, ['Options', 'Delete the tailored version'], 'Delete it'],
		['clearing the record', GENERAL, ['Options', 'Clear this record'], 'Clear'],
		['another version', GENERAL, ['Use another version'], 'Frontend Engineer'],
		['the tailored one again', { ...OWN, ...GENERAL }, [], 'Back to the tailored resume'],
		['its PDF', GENERAL, [], 'Make the PDF'],
		[
			'its PDF again',
			{ ...GENERAL, pdfKeys: [exportKey('resume', 'backend', null, null)] },
			['Options'],
			'Regenerate the PDF'
		]
	])('says so and can be tried again: %s', async (_, props, clicks, submit) => {
		mount(props);
		for (const name of clicks) await fireEvent.click(button(name));
		await answer(submit, refused);
		expect((await screen.findByRole('alert')).textContent).toBe('Not now.');
		expect(button(submit)).toBeTruthy();
	});

	test('closes the options only when it did', async () => {
		mount(OWN);
		await fireEvent.click(options());
		await fireEvent.click(button('Delete the tailored version'));
		await answer('Delete it', refused);
		await screen.findByRole('alert');
		await answer('Delete it', { type: 'success', status: 200 });
		await vi.waitFor(() => expect(options().getAttribute('aria-expanded')).toBe('false'));
		expect(screen.queryByRole('alert')).toBeNull();
	});

	test('is forgotten once something else is saved', async () => {
		const { rerender } = mount(GENERAL);
		await answer('Make the PDF', { type: 'error', error: { message: 'Failed to fetch' } });
		expect((await screen.findByRole('alert')).textContent).toMatch(/PDF couldn't be made/);
		await rerender({ app: { ...GENERAL.app, cv_template_sent: 'citrus' } });
		expect(screen.queryByRole('alert')).toBeNull();
	});
});

describe('an application read without names', () => {
	const sent = { cv_type_sent: 'resume', cv_version_sent: 'app-25' };
	const box = () =>
		screen.queryByRole<HTMLInputElement>('checkbox', { name: /Anonymous application/ });
	const leak = { kind: 'name' as const, term: 'Alex Morgan', context: 'by Alex Morgan, 2024' };

	test('is set before there is a document too, and still says so once it is deleted', async () => {
		const { rerender } = mount({ tailored: TAILORED, app: { ...sent, anonymous: true } });
		expect(box()?.checked).toBe(true);
		const none = { cv_type_sent: null, cv_version_sent: null };
		await rerender({ tailored: null, app: { ...none, anonymous: true } });
		expect(screen.getByRole('button', { name: 'Tailor a resume for this job' })).toBeTruthy();
		expect(box()?.checked).toBe(true);
	});

	test.each<[string, Partial<DocumentForJobProps>, boolean]>([
		['nothing yet', {}, false],
		['a general version', { app: { ...sent, cv_version_sent: 'backend' } }, false],
		['its own version', { tailored: TAILORED, app: sent }, true]
	])('asks first only where its PDF is made again: %s', async (_, props, asks) => {
		const submit = vi.spyOn(HTMLFormElement.prototype, 'requestSubmit').mockReturnValue();
		mount(props);
		// Nothing is said of a name on it while it may have one.
		expect(screen.queryByRole('link', { name: 'See where' })).toBeNull();
		await fireEvent.click(box()!);
		expect(!!screen.queryByText('Make the PDF again without your name?')).toBe(asks);
		expect(submit).toHaveBeenCalledTimes(asks ? 0 : 1);
		submit.mockRestore();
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
			items: [SKILLS],
			document: DOCUMENT
		});
		expect(container.querySelector('#anonymous-check')?.textContent).toContain('prints your name');
	});
});

describe('the contents', () => {
	const sent = { cv_type_sent: 'resume', cv_version_sent: 'app-25' };
	const credit = (skill: string, from: string | null = null) => ({
		skill,
		from,
		categoryId: 4,
		anchorSkillId: from ? 40 : null
	});

	test('offer the words of the job they have under another name', async () => {
		const { container } = mount({
			tailored: TAILORED,
			app: sent,
			items: [SKILLS],
			document: DOCUMENT,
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
			document: DOCUMENT,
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
		const { container } = mount({
			tailored: TAILORED,
			app: sent,
			items: [SKILLS],
			document: DOCUMENT
		});
		const form = container.querySelector('form[action="?/tailorVersion"]');
		expect(form?.querySelector('select')).toBeNull();
		expect(form?.querySelector<HTMLInputElement>('[name="base_slug"]')?.value).toBe('backend');
	});

	test('mark regenerating as due once the profile changed', () => {
		const { unmount } = mount({
			tailored: TAILORED,
			app: sent,
			items: [SKILLS],
			document: DOCUMENT
		});
		expect(screen.getByRole('button', { name: 'Tailor again' })).toBeTruthy();
		expect(screen.queryByText('Your profile changed')).toBeNull();
		unmount();

		mount({
			tailored: TAILORED,
			app: sent,
			items: [SKILLS],
			document: DOCUMENT,
			profileMovedOn: true
		});
		expect(screen.getByText('Your profile changed')).toBeTruthy();
		const button = screen.getByRole('button', { name: 'Tailor again' });
		expect(button.closest('form')?.getAttribute('action')).toBe('?/tailorVersion');
	});

	test('turn into a spinner while it runs', async () => {
		const { rerender } = mount({
			tailored: TAILORED,
			app: sent,
			items: [SKILLS],
			document: DOCUMENT
		});
		const icon = () => screen.getByRole('button', { name: /^Tailor/ }).querySelector('svg');
		expect(icon()?.getAttribute('data-icon')).toBe('rotate');
		await rerender({ tailoringNow: 'resume' });
		expect(icon()?.getAttribute('data-icon')).toBe('circle-notch');
		expect(icon()?.classList.contains('fa-spin')).toBe(true);
	});

	test('say when the last run fell short, and nothing when it did not', () => {
		const run = { ranker: 'semantic', targetPages: 2, pages: 2 };
		const { unmount } = mount({
			tailored: TAILORED,
			app: sent,
			items: [SKILLS],
			document: DOCUMENT,
			lastRun: run
		});
		expect(screen.queryByText(/pages\. Fitting/)).toBeNull();
		expect(screen.queryByText(/rougher than usual/)).toBeNull();
		unmount();

		mount({
			tailored: TAILORED,
			app: sent,
			items: [SKILLS],
			document: DOCUMENT,
			lastRun: { ...run, ranker: 'lexical', pages: 3 }
		});
		expect(screen.getByText(/This is 3 pages\. Fitting it on 2/)).toBeTruthy();
		expect(screen.getByText(/rougher than usual/)).toBeTruthy();
	});
});

describe('a run that was already going when the page loaded', () => {
	const sent = { cv_type_sent: 'resume', cv_version_sent: 'app-25' };
	const answers = (...states: unknown[]) => {
		const fetch = vi.fn(async () => ({ ok: true, json: async () => states.shift() }));
		vi.stubGlobal('fetch', fetch);
		return fetch;
	};
	const over = { running: null, outcome: null };

	beforeEach(() => vi.useFakeTimers());
	afterEach(() => {
		vi.useRealTimers();
		vi.unstubAllGlobals();
	});

	test('is waited for, and says what it changed', async () => {
		const run = {
			ranker: 'semantic',
			targetPages: 2,
			pages: 2,
			changes: { on: 3, off: 1, reworded: 0 }
		};
		answers({ running: 'resume', outcome: null }, { ...over, outcome: { run } });
		const props = { tailored: TAILORED, app: sent, items: [SKILLS], document: DOCUMENT };
		const { rerender } = mount({ ...props, tailoringNow: 'resume' });

		const button = () => screen.getByRole<HTMLButtonElement>('button', { name: /^Tailor/ });
		expect(button().textContent).toContain('Tailoring…');
		expect(button().disabled).toBe(true);
		await vi.advanceTimersByTimeAsync(2_000);
		expect(invalidateAll).not.toHaveBeenCalled();
		await vi.advanceTimersByTimeAsync(2_000);
		expect(invalidateAll).toHaveBeenCalledOnce();

		await rerender({ tailoringNow: null });
		expect(button().disabled).toBe(false);
		expect(screen.getByText('Done: 3 shown, 1 hidden.')).toBeTruthy();
	});

	test('shows the offer, not the half-made version, when it is the first one', () => {
		answers();
		mount({ tailored: TAILORED, tailoringNow: 'cv' });
		expect(screen.getByRole('button', { name: 'Tailoring…' })).toBeTruthy();
		expect(screen.getByRole('heading', { name: 'Tailor your CV' })).toBeTruthy();
	});

	test('that died says so', async () => {
		answers(over);
		const { rerender } = mount({ tailored: TAILORED, app: sent, tailoringNow: 'resume' });
		await vi.advanceTimersByTimeAsync(2_000);
		await rerender({ tailoringNow: null });
		expect(screen.getByRole('alert').textContent).toContain('stopped before it was done');
	});
});
