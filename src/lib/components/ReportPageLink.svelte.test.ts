import { render } from '@testing-library/svelte';
import { expect, it, vi } from 'vitest';

const state = vi.hoisted(() => ({
	page: { url: new URL('https://jobs.example/'), params: {} as Record<string, string> }
}));
vi.mock('$app/state', () => state);

import ReportPageLink from './ReportPageLink.svelte';

function reported(url: string, slug: string) {
	state.page = { url: new URL(url), params: { slug } };
	const { container, unmount } = render(ReportPageLink);
	const href = container.querySelector('a')!.getAttribute('href')!;
	unmount();
	return new URL(href, 'https://jobs.example/').searchParams.get('page');
}

it('names the page without what follows its path, which can hold a key', () => {
	expect(reported('https://jobs.example/p/alex-morgan/portfolio?t=secret', 'alex-morgan')).toBe(
		'/p/alex-morgan/portfolio'
	);
});

it('names the portfolio at the root of its owner’s own domain', () => {
	expect(reported('https://alex.example/', 'alex-morgan')).toBe('/p/alex-morgan/portfolio');
});
