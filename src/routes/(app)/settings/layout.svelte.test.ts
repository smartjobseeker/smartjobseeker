import { expect, test, vi } from 'vitest';
import { createRawSnippet } from 'svelte';
import { render, screen } from '@testing-library/svelte';

const state = vi.hoisted(() => ({
	page: { data: {}, url: new URL('http://localhost/settings') }
}));
vi.mock('$app/state', () => state);
// jsdom has none, and the tabs measure themselves with it.
vi.stubGlobal(
	'ResizeObserver',
	class {
		observe() {}
		disconnect() {}
	}
);

const { default: Layout } = await import('./+layout.svelte');
const children = createRawSnippet(() => ({ render: () => '<p>The tab</p>' }));

test.each([
	['/settings', true],
	['/settings/profiles', false],
	['/settings/legal', false]
])('says on General alone that it is for all profiles: %s', (path, shown) => {
	state.page.url = new URL(`http://localhost${path}`);
	render(Layout, { children });
	expect(screen.getByRole('heading', { name: 'Account Settings' })).toBeTruthy();
	expect(screen.queryByText('For all your profiles') !== null).toBe(shown);
});
