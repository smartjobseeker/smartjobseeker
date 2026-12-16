import { describe, expect, test, beforeEach, vi } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/svelte';
import LocaleTabs from './LocaleTabs.svelte';
import { translations } from '#lib/stores/translations.svelte.ts';

let puts: unknown[];

beforeEach(() => {
	puts = [];
	// The panel keeps itself in view with one; jsdom has none.
	vi.stubGlobal(
		'ResizeObserver',
		class {
			observe() {}
			unobserve() {}
			disconnect() {}
		}
	);
	vi.stubGlobal(
		'fetch',
		vi.fn(async (_url: string, init?: RequestInit) => {
			if (init?.method === 'PUT') puts.push(JSON.parse(String(init.body)));
			return new Response('{}', { status: 200 });
		})
	);
	translations.languages = ['en'];
	translations.setActive('en');
});

describe('LocaleTabs', () => {
	test('with only the base language there are no tabs, just the gear', () => {
		render(LocaleTabs);
		expect(screen.queryAllByRole('tab')).toHaveLength(0);
		expect(screen.getByRole('button', { name: 'Choose languages' })).toBeTruthy();
	});

	test('shows a tab per chosen language, in registry order', () => {
		translations.languages = ['en', 'nl', 'fr'];
		render(LocaleTabs);
		expect(screen.getAllByRole('tab').map((t) => t.textContent?.trim())).toEqual([
			'en',
			'nl',
			'fr'
		]);
	});

	test('ticking a language in the panel adds its tab and saves the choice', async () => {
		render(LocaleTabs);
		await fireEvent.click(screen.getByRole('button', { name: 'Choose languages' }));
		await fireEvent.click(screen.getByRole('checkbox', { name: /Deutsch/ }));

		await vi.waitFor(() => expect(screen.getAllByRole('tab')).toHaveLength(2));
		expect(puts).toEqual([{ languages: ['en', 'de'] }]);
	});

	test('hiding the language in use falls back to the base', async () => {
		translations.languages = ['en', 'nl'];
		translations.setActive('nl');
		render(LocaleTabs);
		await fireEvent.click(screen.getByRole('button', { name: 'Choose languages' }));
		await fireEvent.click(screen.getByRole('checkbox', { name: /Nederlands/ }));

		await vi.waitFor(() => expect(translations.activeLocale).toBe('en'));
	});
});
