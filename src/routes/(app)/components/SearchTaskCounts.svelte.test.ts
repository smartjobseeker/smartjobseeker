import { describe, expect, test } from 'vitest';
import { render, screen } from '@testing-library/svelte';
import SearchTaskCounts from './SearchTaskCounts.svelte';

const NONE = { total: 4, active: 4, failing: 0, blocked: 0, partial: 0 };

describe('SearchTaskCounts', () => {
	test('links each count to the list with only those tasks', () => {
		render(SearchTaskCounts, { summary: { ...NONE, failing: 2, blocked: 1 } });
		const links = screen.getAllByRole('link');
		expect(links.map((a) => a.textContent?.replace(/\s+/g, ' ').trim())).toEqual([
			'1 waiting for you',
			'2 failing'
		]);
		expect(links[1].getAttribute('href')).toMatch(/jobs\/import\/tasks\?show=failing$/);
	});

	test('clears the filter from the count in use', () => {
		const summary = { ...NONE, failing: 2, blocked: 1 };
		render(SearchTaskCounts, { summary, chips: true, current: 'failing' });
		const links = screen.getAllByRole('link');
		expect(links.map((a) => a.getAttribute('aria-current'))).toEqual([null, 'true']);
		expect(links[1].getAttribute('href')).toMatch(/jobs\/import\/tasks$/);
	});

	test('shows nothing when no task needs a look', () => {
		render(SearchTaskCounts, { summary: NONE });
		expect(screen.queryAllByRole('link')).toEqual([]);
	});
});
