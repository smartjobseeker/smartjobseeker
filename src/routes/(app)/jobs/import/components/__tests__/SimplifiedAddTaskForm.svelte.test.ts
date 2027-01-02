import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/svelte';
import SimplifiedAddTaskForm from '../SimplifiedAddTaskForm.svelte';

const platforms = [
	{
		id: 16,
		key: 'linkedin',
		name: 'LinkedIn',
		url: 'https://www.linkedin.com/',
		search_page_url: 'https://www.linkedin.com/jobs/search/'
	},
	{
		id: 21,
		key: 'sveltejobs',
		name: 'SvelteJobs',
		url: 'https://sveltejobs.dev/',
		search_page_url: null
	},
	{
		id: 30,
		key: 'jobicy',
		name: 'Jobicy',
		url: 'https://jobicy.com/',
		search_page_url: null,
		fetch_mode: 'feed'
	}
];

/** What the form held when an address was sent. */
let sent: Record<string, FormDataEntryValue>[] = [];
/** The keywords that were counted. */
let asked: string[] = [];

beforeEach(() => {
	sent = [];
	asked = [];
	vi.spyOn(HTMLFormElement.prototype, 'requestSubmit').mockImplementation(function (
		this: HTMLFormElement
	) {
		sent.push(Object.fromEntries(new FormData(this)));
	});
	vi.stubGlobal(
		'fetch',
		vi.fn(async (url: string) => {
			if (!url.includes('/search-preview')) return Response.json({ preview: null });
			asked.push(new URL(url, 'http://localhost').searchParams.get('keywords')!);
			return Response.json({ counts: { 30: { jobs: 12, thisWeek: 3, inTitle: 5 } } });
		})
	);
});
afterEach(() => {
	vi.restoreAllMocks();
	vi.unstubAllGlobals();
});

function renderForm(
	props: {
		tasks?: { id: number; platform_id: number; search_term?: string }[];
		suggested?: { keywords: string; fromPreferences: string | null };
	} = {}
) {
	render(SimplifiedAddTaskForm, {
		profileId: 1,
		platforms,
		suggested: { keywords: 'python developer', fromPreferences: null },
		onCancel: () => {},
		onAdded: () => {},
		...props
	});
}

const keywordsField = () => screen.getByRole('textbox', { name: 'What are you looking for?' });
const siteField = () => screen.getByRole('textbox', { name: /address of another job board/ });
const type = (value: string) => fireEvent.input(siteField(), { target: { value } });
const board = (name: RegExp) => screen.getByRole('checkbox', { name }) as HTMLInputElement;
const addButton = () => screen.getByRole('button', { name: 'Add' }) as HTMLButtonElement;
const held = () => {
	const data = new FormData(document.querySelector('form')!);
	return { keywords: data.get('keywords'), sites: data.getAll('platform_id') };
};

describe('SimplifiedAddTaskForm', () => {
	test('sends one search for all the boards that are picked', async () => {
		renderForm();
		expect(screen.queryByRole('button', { name: /^Add/ })).toBeNull();
		await fireEvent.click(board(/^LinkedIn/));
		expect(screen.getByRole('button', { name: 'Add import' })).toBeDefined();
		await fireEvent.click(board(/^SvelteJobs/));
		expect(screen.getByRole('button', { name: 'Add 2 imports' })).toBeDefined();
		expect(held()).toEqual({ keywords: 'python developer', sites: ['16', '21'] });
	});

	test('does not send a board again that got its task while another was refused', async () => {
		const props = { profileId: 1, platforms, onCancel: () => {}, onAdded: () => {} };
		const suggested = { keywords: 'python developer', fromPreferences: null };
		const { rerender } = render(SimplifiedAddTaskForm, { ...props, suggested });
		await fireEvent.click(board(/^LinkedIn/));
		await fireEvent.click(board(/^SvelteJobs/));
		// A listing page keeps no keywords.
		await rerender({ tasks: [{ id: 5, platform_id: 21, search_term: null }] });
		expect(held().sites).toEqual(['16']);
	});

	test('counts what the keywords find, again once they change', async () => {
		renderForm();
		expect(await screen.findByText('12 jobs')).toBeDefined();
		expect(screen.getByText('3 this week')).toBeDefined();
		expect(screen.getByText('5 in the title')).toBeDefined();
		await fireEvent.input(keywordsField(), { target: { value: 'designer' } });
		expect(screen.queryByText('12 jobs')).toBeNull();
		await waitFor(() => expect(asked).toEqual(['python developer', 'designer']));
		expect(await screen.findByText('12 jobs')).toBeDefined();
	});

	test('warns when a board would be searched without keywords, not for a listing page', async () => {
		renderForm({ suggested: { keywords: '', fromPreferences: null } });
		await fireEvent.click(board(/^SvelteJobs/));
		expect(screen.queryByText(/Without keywords/)).toBeNull();
		await fireEvent.click(board(/^LinkedIn/));
		expect(screen.getByText(/Without keywords/)).toBeDefined();
	});

	test('adds a site by its address, also without https', async () => {
		renderForm();
		await type('acme.example.com/jobs');
		await fireEvent.click(addButton());
		await waitFor(() =>
			expect(sent).toEqual([
				{ keywords: 'python developer', address: 'https://acme.example.com/jobs' }
			])
		);
	});

	test('Enter on the address of a board we have picks that board', async () => {
		renderForm();
		await type('https://linkedin.com');
		expect(screen.queryByRole('checkbox', { name: /^SvelteJobs/ })).toBeNull();
		await fireEvent.keyDown(siteField(), { key: 'Enter' });
		expect(board(/^LinkedIn/).checked).toBe(true);
		expect(board(/^SvelteJobs/).checked).toBe(false);
		expect(sent).toEqual([]);
	});

	test('the search page of a board we have picks that board, another page of it does not', async () => {
		renderForm();
		await type('https://www.linkedin.com/jobs/search/');
		expect(screen.queryByRole('button', { name: 'Add' })).toBeNull();
		await fireEvent.keyDown(siteField(), { key: 'Enter' });
		expect(board(/^LinkedIn/).checked).toBe(true);
		await type('https://www.linkedin.com/jobs/collections/');
		expect(addButton()).toBeDefined();
		expect(screen.getByText(/We already have LinkedIn.*without your keywords/)).toBeDefined();
	});

	test('a name we do not know cannot be added, and says what is needed', async () => {
		renderForm();
		await type('Acme Careers');
		expect(screen.queryByRole('button', { name: 'Add' })).toBeNull();
		expect(screen.getByText(/Paste its web address/)).toBeDefined();
	});

	test('a board in use can be searched for something else, not for the same', async () => {
		renderForm({
			tasks: [
				{ id: 7, platform_id: 16, search_term: 'Python Developer' },
				{ id: 8, platform_id: 21 }
			]
		});
		const same = screen.getByRole('link', { name: /LinkedIn.*Has this search/ });
		expect(same.getAttribute('href')).toMatch(/\/jobs\/import\/tasks\/7$/);
		expect(screen.getByRole('link', { name: /SvelteJobs.*Open import/ })).toBeDefined();

		await fireEvent.input(keywordsField(), { target: { value: 'django' } });
		await fireEvent.click(board(/^LinkedIn.*1 import/));
		expect(held().sites).toEqual(['16']);
		// Back to the search it has: nothing to add there any more.
		await fireEvent.input(keywordsField(), { target: { value: 'python developer' } });
		expect(held().sites).toEqual([]);
	});

	test('groups the boards by what they need, the ones that often fail last', () => {
		const site = (id: number, name: string, more: object = {}) => ({
			id,
			key: name.toLowerCase(),
			name,
			url: `https://${name.toLowerCase()}.example.com/`,
			search_page_url: 'https://example.com/jobs',
			...more
		});
		const account = { sign_in_first: true, login_page_url: 'https://example.com/login' };
		render(SimplifiedAddTaskForm, {
			profileId: 1,
			platforms: [
				site(1, 'Failing', { ...account, often_fails: true }),
				site(2, 'Gated', account),
				site(3, 'Open', { login_page_url: 'https://example.com/login' }),
				site(4, 'Feed', { fetch_mode: 'feed', search_page_url: null })
			],
			onCancel: () => {},
			onAdded: () => {}
		});
		const names = (heading: string) =>
			within(screen.getByRole('heading', { name: heading }).parentElement!)
				.getAllByRole('checkbox')
				.map((box) => box.closest('label')!.textContent?.trim().split(/\s+/)[0]);
		expect(names('Works right away')).toEqual(['Feed']);
		expect(names('Needs your browser')).toEqual(['Open']);
		expect(names('Needs your browser and an account')).toEqual(['Gated', 'Failing']);
		expect(screen.getByRole('checkbox', { name: /Failing.*often fail/ })).toBeDefined();
	});
});
