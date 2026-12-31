/**
 * The header's dropdown button: an icon on its own, so its name is in words.
 */
import { describe, expect, test, vi } from 'vitest';
import { createRawSnippet } from 'svelte';
import { fireEvent, render } from '@testing-library/svelte';

vi.mock('$app/state', () => ({ page: { url: new URL('http://localhost/home') } }));

import HeaderDropdown from './HeaderDropdown.svelte';

const trigger = createRawSnippet(() => ({ render: () => '<span>🔔</span>' }));
const children = createRawSnippet(() => ({ render: () => '<p>menu</p>' }));

describe('HeaderDropdown', () => {
	test('names its button and says whether it is open', async () => {
		const { getByRole, queryByText } = render(HeaderDropdown, {
			props: { trigger, children, label: 'Notifications' }
		});
		const button = getByRole('button', { name: 'Notifications' });
		expect(button.getAttribute('aria-expanded')).toBe('false');
		expect(queryByText('menu')).toBeNull();

		await fireEvent.click(button);
		expect(button.getAttribute('aria-expanded')).toBe('true');
		expect(queryByText('menu')).not.toBeNull();
	});

	test('closes on Escape, with the focus back on its button', async () => {
		const { getByRole, queryByText } = render(HeaderDropdown, {
			props: { trigger, children, label: 'Notifications' }
		});
		const button = getByRole('button', { name: 'Notifications' });
		await fireEvent.click(button);
		await fireEvent.keyDown(document.body, { key: 'a' });
		expect(queryByText('menu')).not.toBeNull();

		await fireEvent.keyDown(document.body, { key: 'Escape' });
		expect(queryByText('menu')).toBeNull();
		expect(document.activeElement).toBe(button);
	});
});
