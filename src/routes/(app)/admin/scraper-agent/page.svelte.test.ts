import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/svelte';
import ScraperAgentPage from './+page.svelte';

/**
 * The create form's prompt box. The agent's default prompt is not in this
 * repo: the box starts empty, and an empty box sends no prompt, so the agent
 * runs with its own.
 */

const { gotoMock } = vi.hoisted(() => ({ gotoMock: vi.fn() }));

vi.mock('$app/navigation', () => ({ goto: gotoMock }));
vi.mock('$app/paths', () => ({
	resolve: (route: string, params?: Record<string, string>) =>
		route.replace('/(app)', '').replace('[id]', params?.id ?? '')
}));
vi.mock('$app/state', () => ({
	page: { url: new URL('http://localhost/admin/scraper-agent') }
}));

const DATA = {
	users: [{ id: 'u1', name: 'Alex Morgan' }],
	profiles: [{ id: 12, name: 'Alex Morgan', userId: 'u1', userName: 'Alex Morgan' }],
	searchTasks: [
		{
			id: 7,
			platformName: 'Example Jobs',
			note: null,
			profileId: 12,
			profileName: 'Alex Morgan',
			userId: 'u1',
			userName: 'Alex Morgan'
		}
	]
};

/** Every POST body the page sent. */
let posted: Record<string, unknown>[] = [];

beforeEach(() => {
	posted = [];
	gotoMock.mockReset();
	vi.stubGlobal(
		'fetch',
		vi.fn(async (_url: string, init?: RequestInit) => {
			if (init?.method === 'POST') {
				posted.push(JSON.parse(String(init.body)));
				return new Response(JSON.stringify({ id: 99 }), { status: 200 });
			}
			return new Response(JSON.stringify({ sessions: [] }), { status: 200 });
		})
	);
});

afterEach(() => {
	vi.unstubAllGlobals();
});

async function openForm() {
	render(ScraperAgentPage, { props: { data: DATA as never } });
	await fireEvent.click(screen.getByRole('button', { name: /New Session/ }));
	return screen.getByLabelText(/System Prompt/) as HTMLTextAreaElement;
}

async function fillRequired() {
	await fireEvent.change(screen.getByLabelText('Search Task'), { target: { value: '7' } });
	await fireEvent.input(screen.getByLabelText(/Goal/), { target: { value: 'Import three pages' } });
}

describe('scraper agent create form', () => {
	test('the prompt box starts empty and says what empty means', async () => {
		const box = await openForm();

		expect(box.value).toBe('');
		expect(box.placeholder).toBe("Leave empty to run with the agent's default prompt.");
		expect(screen.queryByRole('button', { name: 'Use the default' })).toBeNull();
	});

	test('an empty box sends no prompt', async () => {
		await openForm();
		await fillRequired();
		await fireEvent.click(screen.getByRole('button', { name: /Start/ }));

		await waitFor(() => expect(posted).toHaveLength(1));
		expect(posted[0]).toMatchObject({ searchTaskId: 7, goal: 'Import three pages' });
		expect(posted[0].systemPrompt).toBeUndefined();
	});

	test('a prompt typed in the box is sent, and "Use the default" empties it', async () => {
		const box = await openForm();
		await fireEvent.input(box, { target: { value: 'Only look at pagination.' } });

		await fireEvent.click(screen.getByRole('button', { name: 'Use the default' }));
		expect(box.value).toBe('');

		await fireEvent.input(box, { target: { value: 'Only look at pagination.' } });
		await fillRequired();
		await fireEvent.click(screen.getByRole('button', { name: /Start/ }));

		await waitFor(() => expect(posted).toHaveLength(1));
		expect(posted[0].systemPrompt).toBe('Only look at pagination.');
	});
});
