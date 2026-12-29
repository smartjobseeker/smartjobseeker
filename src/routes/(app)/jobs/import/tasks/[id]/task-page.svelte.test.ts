/**
 * Where the browser of a run is on the task's page: in the page where there is
 * room, behind a button where there is not, and nowhere while no run has one.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/svelte';
import Page from './+page.svelte';

vi.mock('#lib/components/screen-stream.ts', () => ({ followScreen: () => () => {} }));
vi.mock('#lib/vnc/VncView.svelte', () => ({ default: () => {} }));
vi.mock('$app/state', () => ({
	page: { url: new URL('http://x/'), data: { timeFormat: '24h' }, params: {} }
}));
vi.mock('$app/navigation', () => ({
	goto: vi.fn(),
	refreshAll: vi.fn(),
	beforeNavigate: vi.fn(),
	afterNavigate: vi.fn()
}));

const DEVICE = 3;
const task = (id: number, status: string, over: object = {}) =>
	({
		searchTask: {
			id,
			status,
			platform_id: 1,
			job_platform: { name: 'Acme', url: 'https://acme.example' },
			sjsbrowser_api_key: DEVICE,
			browser_provider: 'tunnel',
			last_run: '2026-01-01',
			status_message: null,
			...over
		},
		apiKeyDevices: [{ apiKeyId: DEVICE, apiKeyName: 'Laptop' }],
		browserProvider: 'tunnel',
		isDemo: false,
		uiPreferences: {},
		signIns: [],
		profileSkillLevels: {},
		browserImport: true
	}) as never;

function show(wide: boolean, status: string, over: object = {}) {
	vi.stubGlobal('matchMedia', () => ({
		matches: wide,
		addEventListener() {},
		removeEventListener() {}
	}));
	vi.stubGlobal('fetch', async () => Response.json({ status, runs: [], devices: [] }));
	return render(Page, { props: { data: task(1, status, over) } });
}

const browser = () => screen.queryByTitle('Hide the browser');
const button = () => screen.queryByRole('button', { name: /^(Watch|Open) the browser$/ });

beforeEach(() => vi.useFakeTimers({ toFake: ['setInterval'] }));
afterEach(() => {
	vi.useRealTimers();
	vi.unstubAllGlobals();
});

describe('the browser on the page of a task', () => {
	it.each([true, false])('is not there while no import runs (wide: %s)', (wide) => {
		show(wide, 'idle');
		expect(browser()).toBeNull();
		expect(button()).toBeNull();
	});

	it('shows by itself on a wide screen, and can be hidden', async () => {
		show(true, 'running');
		expect(button()).toBeNull();
		await fireEvent.click(browser()!);
		expect(browser()).toBeNull();
		await fireEvent.click(button()!);
		expect(browser()).toBeTruthy();
	});

	it('is one press away on a narrow screen', async () => {
		show(false, 'running');
		expect(browser()).toBeNull();
		await fireEvent.click(button()!);
		expect(browser()).toBeTruthy();
	});

	it.each([true, false])('has one Continue for a run that waits (wide: %s)', (wide) => {
		show(wide, 'blocked');
		expect(screen.getAllByRole('button', { name: 'Continue' })).toHaveLength(1);
	});

	it('is shown again for the next task, though it was hidden for this one', async () => {
		const { rerender } = show(true, 'running');
		await fireEvent.click(browser()!);
		await rerender({ data: task(2, 'running') });
		expect(browser()).toBeTruthy();
		await rerender({ data: task(3, 'idle') });
		expect(browser()).toBeNull();
	});

	it('is not there for a feed, which uses none', () => {
		show(true, 'running', { job_platform: { name: 'Acme', fetch_mode: 'feed' } });
		expect(browser()).toBeNull();
		expect(button()).toBeNull();
	});
});
