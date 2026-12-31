import { afterEach, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/svelte';
import ScheduleOffer from './ScheduleOffer.svelte';

afterEach(() => vi.unstubAllGlobals());

function offer(answer: Response) {
	const fetched = vi.fn(async (_url: string, _init: RequestInit) => answer);
	vi.stubGlobal('fetch', fetched);
	const props = { taskId: 7, siteName: 'Acme', onScheduled: vi.fn(), onDismiss: vi.fn() };
	render(ScheduleOffer, { props });
	return { ...props, fetched };
}

it('sets the task to every week', async () => {
	const { fetched, onScheduled } = offer(Response.json({}));
	await fireEvent.click(screen.getByRole('button', { name: 'Every week' }));
	await waitFor(() => expect(onScheduled).toHaveBeenCalled());
	const [url, init] = fetched.mock.calls[0];
	expect(url).toBe('/api/import-tasks/7');
	expect(JSON.parse(String(init.body))).toEqual({ schedule_interval_hours: 168 });
});

it('says so when that was not saved', async () => {
	vi.spyOn(console, 'error').mockImplementation(() => {});
	const { onScheduled } = offer(new Response(null, { status: 500 }));
	await fireEvent.click(screen.getByRole('button', { name: 'Every week' }));
	expect(await screen.findByRole('alert')).toBeTruthy();
	expect(onScheduled).not.toHaveBeenCalled();
});
