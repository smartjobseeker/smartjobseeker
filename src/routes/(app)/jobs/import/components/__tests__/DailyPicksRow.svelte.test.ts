import { afterEach, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/svelte';
import DailyPicksRow from '../DailyPicksRow.svelte';

afterEach(() => vi.unstubAllGlobals());

const PICKS = { enabled: true, perDay: 10, needs: null, last: null };

function row(picks: object, answer = Response.json({})) {
	const fetched = vi.fn(async (_url: string, _init: RequestInit) => answer);
	vi.stubGlobal('fetch', fetched);
	render(DailyPicksRow, {
		props: { picks: { ...PICKS, ...picks }, profileId: 12, ago: () => '3h ago' }
	});
	return () => JSON.parse(String(fetched.mock.calls[0][1].body));
}
const toggle = () => screen.getByRole('switch');

it('is paused and keeps the number', async () => {
	const sent = row({});
	await fireEvent.click(toggle());
	expect(toggle().getAttribute('aria-checked')).toBe('false');
	expect(sent()).toEqual({ profile_id: 12, corpus_picks_enabled: false });
	expect(screen.queryByRole('combobox')).toBeNull();
});

it('takes another number a day', async () => {
	const sent = row({});
	await fireEvent.change(screen.getByRole('combobox'), { target: { value: '25' } });
	expect(sent()).toEqual({ profile_id: 12, corpus_picks_per_day: 25 });
});

it('goes back, and says so, when it was not saved', async () => {
	row({}, new Response(null, { status: 500 }));
	await fireEvent.click(toggle());
	expect(await screen.findByRole('alert')).toBeTruthy();
	await waitFor(() => expect(toggle().getAttribute('aria-checked')).toBe('true'));
});

it('says what it found last, or what it still needs', () => {
	row({ last: { at: new Date(), jobs: 1 } });
	expect(screen.getByTestId('daily-picks').textContent).toMatch(/3h ago \(1\s+job\)/);
	row({ needs: 'skills' });
	expect(screen.getByText('Add your skills')).toBeTruthy();
});
