/**
 * The job list while a new profile's first jobs come in: when it is loaded
 * again, when it waits to be asked, and when it stops looking.
 */
import { flushSync } from 'svelte';
import { fireEvent, render, screen } from '@testing-library/svelte';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { PageData } from './$types';
import FirstPicksPanel from './components/FirstPicksPanel.svelte';
import { firstPicksWatch, type FirstPicksWatch } from './first-picks.svelte';

type Picks = NonNullable<PageData['firstPicks']>;

const running = (found: number, scored = found): Picks => ({
	running: { openings: 900, of: 50 },
	found,
	scored
});
const over = (found: number, scored = found): Picks => ({ running: null, found, scored });

describe('firstPicksWatch', () => {
	/** What the server says from now on. */
	let now: Picks | null;
	let busy: boolean;
	let data = $state.raw({} as PageData);
	const reload = vi.fn();
	const fetched = vi.fn();
	let stop = () => {};

	const loaded = (firstPicks: Picks | null, profile = 7) =>
		({ selectedProfile: { id: profile }, firstPicks }) as PageData;

	function watch(firstPicks: Picks | null): FirstPicksWatch {
		data = loaded(firstPicks);
		let picks!: FirstPicksWatch;
		stop = $effect.root(() => {
			picks = firstPicksWatch(() => data, { reload, busy: () => busy });
		});
		flushSync();
		return picks;
	}
	async function seconds(n: number) {
		await vi.advanceTimersByTimeAsync(n * 1_000);
		flushSync();
	}

	beforeEach(() => {
		vi.useFakeTimers();
		vi.clearAllMocks();
		busy = false;
		now = null;
		// The page's own load: what it says of the batch is gone once that is over.
		reload.mockImplementation(async () => {
			data = loaded(now?.running ? now : null);
		});
		vi.stubGlobal('fetch', async (url: string) => {
			fetched(url);
			return now ? { ok: true, json: async () => now } : { ok: false };
		});
	});
	afterEach(() => {
		stop();
		vi.useRealTimers();
		vi.unstubAllGlobals();
	});

	it('does nothing for a list no first batch comes into', async () => {
		const picks = watch(null);
		await seconds(60);
		expect(picks.phase).toBeNull();
		expect(fetched).not.toHaveBeenCalled();
	});

	it('loads the list again each time more jobs have a score, and then says it is done', async () => {
		const picks = watch({ running: {}, found: 0, scored: 0 });
		expect([picks.phase, picks.of]).toEqual(['finding', null]);

		now = running(7, 4);
		await seconds(2);
		expect(reload).toHaveBeenCalledTimes(1);
		expect([picks.found, picks.of, picks.openings, picks.unseen]).toEqual([7, 50, 900, 0]);

		await seconds(2);
		expect(reload).toHaveBeenCalledTimes(1);

		now = over(50);
		await seconds(2);
		expect(reload).toHaveBeenCalledTimes(2);
		expect([picks.phase, picks.found, picks.unseen]).toEqual(['done', 50, 0]);

		fetched.mockClear();
		await seconds(60);
		expect(fetched).not.toHaveBeenCalled();
	});

	it('leaves the list alone under their hands, and counts what is new until they ask', async () => {
		const picks = watch(running(5));
		busy = true;
		now = running(12);
		await seconds(4);
		expect(reload).not.toHaveBeenCalled();
		expect(picks.unseen).toBe(7);

		await picks.show();
		flushSync();
		expect(reload).toHaveBeenCalledOnce();
		expect(picks.unseen).toBe(0);
	});

	it('counts nothing as new that a filter of theirs has loaded since', async () => {
		const picks = watch(running(5));
		busy = true;
		now = running(12);
		await seconds(2);
		expect(picks.unseen).toBe(7);
		data = loaded(now);
		flushSync();
		expect(picks.unseen).toBe(0);

		now = over(20);
		await seconds(2);
		expect([picks.phase, picks.unseen]).toEqual(['done', 8]);
		data = loaded(null);
		flushSync();
		expect(picks.unseen).toBe(0);
	});

	it('waits half a minute for the last scores, since one that failed never comes', async () => {
		const picks = watch(running(48));
		now = over(50, 49);
		await seconds(28);
		expect(picks.phase).toBe('finding');
		await seconds(6);
		expect(picks.phase).toBe('done');
	});

	it('goes on through an answer that failed, and asks less often after five minutes', async () => {
		const picks = watch(running(3));
		now = null;
		await seconds(10);
		expect(picks.phase).toBe('finding');
		expect(picks.slow).toBe(false);

		now = running(3);
		await seconds(5 * 60);
		expect(picks.slow).toBe(true);
		fetched.mockClear();
		await seconds(60);
		expect(fetched.mock.calls.length).toBeLessThanOrEqual(5);
	});

	it('follows the profile that is open', async () => {
		const picks = watch(running(20));
		data = loaded(running(2), 8);
		flushSync();
		expect(picks.found).toBe(2);

		data = loaded(null, 9);
		flushSync();
		expect(picks.phase).toBeNull();
		fetched.mockClear();
		await seconds(10);
		expect(fetched).not.toHaveBeenCalled();
	});
});

describe('FirstPicksPanel', () => {
	const picks = (over: Partial<FirstPicksWatch>) =>
		({
			phase: 'finding',
			found: 0,
			of: null,
			openings: null,
			unseen: 0,
			slow: false,
			show: async () => {},
			dismiss: vi.fn(),
			...over
		}) as FirstPicksWatch;

	it('says how many there are of how many, once that is known', async () => {
		const { rerender } = render(FirstPicksPanel, { picks: picks({}), onShow: () => {} });
		expect(screen.getByRole('status').textContent).toContain('Finding jobs for you');
		expect(screen.queryByText(/\d+ of \d+/)).toBeNull();

		await rerender({ picks: picks({ found: 12, of: 50, openings: 900 }) });
		expect(screen.getByText('12 of up to 50')).toBeTruthy();
	});

	it('offers the new ones, and is closed when they are all in', async () => {
		const onShow = vi.fn();
		const done = picks({ phase: 'done', found: 50, unseen: 1 });
		render(FirstPicksPanel, { picks: done, onShow });
		await fireEvent.click(screen.getByRole('button', { name: 'Show 1 new job' }));
		expect(onShow).toHaveBeenCalledOnce();

		await fireEvent.click(screen.getByRole('button', { name: 'Close' }));
		expect(done.dismiss).toHaveBeenCalledOnce();
	});

	it('is not there when nothing was found: the empty list says so', () => {
		const { container } = render(FirstPicksPanel, {
			picks: picks({ phase: 'done' }),
			onShow: () => {}
		});
		expect(container.textContent?.trim()).toBe('');
	});
});
