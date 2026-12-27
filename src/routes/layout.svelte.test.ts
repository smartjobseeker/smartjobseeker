/** Which pages get the statistics script (SEC-015). */
import { createRawSnippet } from 'svelte';
import { render } from '@testing-library/svelte';
import { afterEach, describe, expect, it, vi } from 'vitest';

const state = vi.hoisted(() => ({
	page: { route: { id: '/' as string | null }, url: new URL('https://app.example.com/') }
}));
vi.mock('$app/state', () => state);
vi.mock('$app/env', () => ({ browser: true }));

import Layout from './+layout.svelte';

const scripts = () => document.head.querySelectorAll<HTMLScriptElement>('script[data-website-id]');

function open(id: string, path: string) {
	state.page.route.id = id;
	state.page.url = new URL(path, 'https://app.example.com');
	render(Layout, {
		data: {
			umamiUrl: 'https://stats.example.com',
			umamiWebsiteId: 'site-1',
			user: null
		} as never,
		children: createRawSnippet(() => ({ render: () => '<p>page</p>' }))
	});
}

afterEach(() => scripts().forEach((script) => script.remove()));

describe('the statistics script', () => {
	it('is on an ordinary page, and sends through the filter', () => {
		open('/(site)/pricing', '/pricing');
		expect(scripts()).toHaveLength(1);
		const filter = (
			window as unknown as Record<string, (type: string, payload: object) => unknown>
		)[scripts()[0].dataset.beforeSend!];
		expect(filter('event', { url: '/invite/SECRET' })).toBeNull();
	});

	it.each([
		['/p/[slug]/(document)/s/[token]', '/p/alex/s/SECRET'],
		['/(auth)/invite/[token]', '/invite/SECRET'],
		['/demo/[token]', '/demo/SECRET'],
		['/p/[slug]/portfolio', '/p/alex/portfolio?t=SECRET']
	])('is not on %s when its address opens something', (id, path) => {
		open(id, path);
		expect(scripts()).toHaveLength(0);
	});
});
