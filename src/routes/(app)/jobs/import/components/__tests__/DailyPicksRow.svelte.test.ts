import { afterEach, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/svelte';
import DailyPicksRow from '../DailyPicksRow.svelte';

afterEach(() => vi.unstubAllGlobals());

const PICKS = {
	enabled: true,
	needs: null,
	last: null,
	startsWithBatch: true,
	pausesWhenAway: true
};

function row(picks: object, answer = Response.json({})) {
	const fetched = vi.fn(async (_url: string, _init: RequestInit) => answer);
	vi.stubGlobal('fetch', fetched);
	render(DailyPicksRow, {
		props: { picks: { ...PICKS, ...picks }, profileId: 12, ago: () => '3h ago' }
	});
	return () => JSON.parse(String(fetched.mock.calls[0][1].body));
}
const toggle = () => screen.getByRole('switch');

it('is paused in the list, without opening its page', async () => {
	const sent = row({});
	const click = new MouseEvent('click', { bubbles: true, cancelable: true });
	toggle().dispatchEvent(click);
	expect(click.defaultPrevented).toBe(true);
	await waitFor(() => expect(toggle().getAttribute('aria-checked')).toBe('false'));
	expect(sent()).toEqual({ profile_id: 12, corpus_picks_enabled: false });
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
	expect(screen.getByText('Needs setup')).toBeTruthy();
});
