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
	}
];

/** What the form held each time it was sent. */
let sent: Record<string, FormDataEntryValue>[] = [];

beforeEach(() => {
	sent = [];
	vi.spyOn(HTMLFormElement.prototype, 'requestSubmit').mockImplementation(function (
		this: HTMLFormElement
	) {
		sent.push(Object.fromEntries(new FormData(this)));
	});
});
afterEach(() => vi.restoreAllMocks());

function renderForm(props: { tasks?: { id: number; platform_id: number }[] } = {}) {
	render(SimplifiedAddTaskForm, { platforms, onCancel: () => {}, ...props });
}

async function type(value: string) {
	await fireEvent.input(screen.getByRole('textbox'), { target: { value } });
}

const addButton = () => screen.getByRole('button', { name: 'Add' }) as HTMLButtonElement;

describe('SimplifiedAddTaskForm', () => {
	test('picking a board adds the task, with nothing else to fill in', async () => {
		renderForm();
		await fireEvent.click(screen.getByRole('button', { name: /^LinkedIn/ }));
		await waitFor(() => expect(sent).toEqual([{ platform_id: '16' }]));
	});

	test('adds a site by its address, also without https', async () => {
		renderForm();
		await type('acme.example.com/jobs');
		await fireEvent.click(addButton());
		await waitFor(() => expect(sent).toEqual([{ address: 'https://acme.example.com/jobs' }]));
	});

	test('the address of a board we have picks that board', async () => {
		renderForm();
		await type('https://linkedin.com');
		expect(screen.queryByRole('button', { name: /^SvelteJobs/ })).toBeNull();
		await fireEvent.keyDown(screen.getByRole('textbox'), { key: 'Enter' });
		await waitFor(() => expect(sent).toEqual([{ platform_id: '16' }]));
	});

	test('a name we do not know cannot be added, and says what is needed', async () => {
		renderForm();
		await type('Acme Careers');
		expect(screen.queryByRole('button', { name: 'Add' })).toBeNull();
		expect(screen.getByText(/Paste its web address/)).toBeDefined();
	});

	test('a board in use can be searched again, a listing page opens its task', () => {
		renderForm({
			tasks: [
				{ id: 7, platform_id: 16 },
				{ id: 8, platform_id: 21 }
			]
		});
		expect(screen.getByRole('button', { name: /LinkedIn.*1 task/ })).toBeDefined();
		const link = screen.getByRole('link', { name: /SvelteJobs.*Open task/ });
		expect(link.getAttribute('href')).toMatch(/\/jobs\/import\/tasks\/8$/);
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
			platforms: [
				site(1, 'Failing', { ...account, often_fails: true }),
				site(2, 'Gated', account),
				site(3, 'Open', { login_page_url: 'https://example.com/login' }),
				site(4, 'Feed', { fetch_mode: 'feed', search_page_url: null })
			],
			onCancel: () => {}
		});
		const names = (heading: string) =>
			within(screen.getByRole('heading', { name: heading }).parentElement!)
				.getAllByRole('button')
				.map((button) => button.textContent?.trim().split(/\s+/)[0]);
		expect(names('Works right away')).toEqual(['Feed']);
		expect(names('Needs your browser')).toEqual(['Open']);
		expect(names('Needs your browser and an account')).toEqual(['Gated', 'Failing']);
		expect(screen.getByRole('button', { name: /Failing.*often fail/ })).toBeDefined();
	});
});
