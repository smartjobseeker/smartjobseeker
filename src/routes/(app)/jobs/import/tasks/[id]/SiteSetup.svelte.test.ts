import { fireEvent, render, screen, waitFor } from '@testing-library/svelte';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { SiteCheck } from '#lib/job-platforms/site-check.ts';
import SiteSetup from './SiteSetup.svelte';

const check: SiteCheck = {
	page_url: 'https://board.example.com/jobs',
	access: 'open',
	signed_in: false,
	sign_in_url: null,
	keywords: true,
	location: false,
	filters: { sort_by: { values: { newest: 'found' }, called: {} } }
};
const onDone = vi.fn();
const props = { taskId: 7, siteName: 'Example Board', initial: null, onDone, pollMs: 1 };
const answer = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });

const fetched = vi.fn<(url: string, init?: RequestInit) => Promise<Response>>();
beforeEach(() => {
	onDone.mockReset();
	fetched.mockReset();
	vi.stubGlobal('fetch', fetched);
});
afterEach(() => vi.unstubAllGlobals());

describe('SiteSetup', () => {
	it('starts, waits until it is done, and says what was found', async () => {
		fetched
			.mockResolvedValueOnce(answer({ ok: true }))
			.mockResolvedValueOnce(answer({ setup: { status: 'working', message: null, check: null } }))
			.mockResolvedValueOnce(answer({ setup: { status: 'done', message: null, check } }));
		render(SiteSetup, props);
		await fireEvent.click(screen.getByRole('button', { name: 'Set up this site' }));
		await waitFor(() => expect(screen.getByText(/Filters it has: Sort by/)).toBeTruthy());
		expect(fetched.mock.calls[0]).toEqual([
			'/api/import-tasks/7/site-setup',
			expect.objectContaining({ method: 'POST' })
		]);
		expect(onDone).toHaveBeenCalledOnce();
		expect(screen.getByText('Ready to import')).toBeTruthy();
		expect(screen.queryByRole('button', { name: 'Set up again' })).toBeNull();
	});

	it('says why it was refused', async () => {
		fetched.mockResolvedValueOnce(answer({ message: 'Try again tomorrow.' }, 429));
		render(SiteSetup, props);
		await fireEvent.click(screen.getByRole('button', { name: 'Set up this site' }));
		expect(await screen.findByText('Try again tomorrow.')).toBeTruthy();
		expect(onDone).not.toHaveBeenCalled();
	});

	it('goes on with one that was under way when the page opened', async () => {
		fetched.mockResolvedValue(
			answer({ setup: { status: 'failed', message: 'It took too long.', check: null } })
		);
		render(SiteSetup, {
			...props,
			initial: { status: 'working' as const, message: null, check: null }
		});
		expect(await screen.findByText(/It took too long/)).toBeTruthy();
	});

	it('cannot be started while an import has the browser, and says so', () => {
		render(SiteSetup, { ...props, notNow: 'Possible again after this import.' });
		const button = screen.getByRole('button', { name: 'Set up this site' }) as HTMLButtonElement;
		expect(button.disabled).toBe(true);
		expect(screen.getByText('Possible again after this import.')).toBeTruthy();
	});
});
