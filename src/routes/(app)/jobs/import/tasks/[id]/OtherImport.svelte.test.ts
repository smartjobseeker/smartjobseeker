import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/svelte';
import OtherImport from './OtherImport.svelte';

const refreshAll = vi.hoisted(() => vi.fn());
vi.mock('$app/navigation', () => ({ refreshAll }));

const fetched = vi.fn();
beforeEach(() => {
	vi.useFakeTimers();
	vi.clearAllMocks();
	vi.stubGlobal('fetch', fetched);
});
afterEach(() => {
	vi.useRealTimers();
	vi.unstubAllGlobals();
});

const show = (status: string, note: string | null = null) =>
	render(OtherImport, { props: { other: { id: 9, status, note, site: 'Acme' } } as never });

it.each([
	['running', 'Acme is running'],
	['stopping', 'Acme is running'],
	['blocked', 'Acme needs you'],
	['queued', 'Acme is in the queue']
])('says how the other import stands, and leads to it: %s', (status, text) => {
	show(status);
	expect(screen.getByRole('link', { name: text }).getAttribute('href')).toMatch(/\/tasks\/9$/);
});

it('tells two tasks on one site apart by their note', () => {
	show('running', 'senior roles');
	expect(screen.getByRole('link').textContent).toContain('senior roles');
});

it('loads the page anew once the other import stands differently, not before', async () => {
	fetched.mockImplementation(async () => Response.json({ status: 'running' }));
	show('running');
	await vi.advanceTimersByTimeAsync(10_000);
	expect(fetched).toHaveBeenCalledWith('/api/import-tasks/9/run');
	expect(refreshAll).not.toHaveBeenCalled();

	fetched.mockImplementation(async () => Response.json({ status: 'success' }));
	await vi.advanceTimersByTimeAsync(10_000);
	expect(refreshAll).toHaveBeenCalledTimes(1);
});
