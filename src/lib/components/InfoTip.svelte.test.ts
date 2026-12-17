import { afterEach, describe, expect, test } from 'vitest';
import { createRawSnippet } from 'svelte';
import { cleanup, fireEvent, render, screen } from '@testing-library/svelte';
import InfoTip from './InfoTip.svelte';

/**
 * A click pins the text open; a second click, a click outside or Escape puts
 * it away. Hover is CSS (`group-hover`), which jsdom does not apply.
 */

afterEach(() => cleanup());

const children = createRawSnippet(() => ({ render: () => '<p>What this card is for.</p>' }));

function panel(): HTMLElement {
	const button = screen.getByRole('button', { name: 'About this card' });
	return document.getElementById(button.getAttribute('aria-controls') ?? '') as HTMLElement;
}

describe('InfoTip', () => {
	test('a click pins it and a second click puts it away', async () => {
		render(InfoTip, { label: 'About this card', children });
		const button = screen.getByRole('button', { name: 'About this card' });

		expect(panel().className).toContain('hidden');
		await fireEvent.click(button);
		expect(button.getAttribute('aria-expanded')).toBe('true');
		expect(panel().className).not.toContain('hidden');
		expect(panel().textContent).toContain('What this card is for.');

		await fireEvent.click(button);
		expect(button.getAttribute('aria-expanded')).toBe('false');
		expect(panel().className).toContain('hidden');
	});

	test('Escape and a click outside close it', async () => {
		render(InfoTip, { label: 'About this card', children });
		const button = screen.getByRole('button', { name: 'About this card' });

		await fireEvent.click(button);
		await fireEvent.keyDown(window, { key: 'Escape' });
		expect(button.getAttribute('aria-expanded')).toBe('false');

		await fireEvent.click(button);
		await fireEvent.pointerDown(document.body);
		expect(button.getAttribute('aria-expanded')).toBe('false');
	});

	test('a click inside the text keeps it open', async () => {
		render(InfoTip, { label: 'About this card', children });
		await fireEvent.click(screen.getByRole('button', { name: 'About this card' }));
		await fireEvent.pointerDown(screen.getByText('What this card is for.'));
		expect(panel().className).not.toContain('hidden');
	});
});
