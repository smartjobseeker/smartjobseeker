import { afterEach, describe, expect, test, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/svelte';
import CopyAmount from './CopyAmount.svelte';

function stubClipboard(writeText: (text: string) => Promise<void>) {
	vi.stubGlobal('navigator', { ...navigator, clipboard: { writeText } });
}

afterEach(() => vi.unstubAllGlobals());

describe('CopyAmount', () => {
	test('copies the bare number it shows, and says so', async () => {
		const writeText = vi.fn(async () => {});
		stubClipboard(writeText);
		render(CopyAmount, { props: { amount: 25_920.4, currency: 'EUR' } });

		await fireEvent.click(screen.getByRole('button', { name: 'Copy €25,920' }));
		expect(writeText).toHaveBeenCalledWith('25920');
		await vi.waitFor(() => expect(screen.getByRole('status').textContent).toBe('Copied'));
	});

	test('says when it could not copy', async () => {
		stubClipboard(async () => {
			throw new Error('denied');
		});
		render(CopyAmount, { props: { amount: 100, currency: 'EUR' } });

		await fireEvent.click(screen.getByRole('button'));
		await vi.waitFor(() => expect(screen.getByRole('status').textContent).toBe("Couldn't copy"));
	});

	test('keeps its click from the line it stands in, which would open', async () => {
		stubClipboard(async () => {});
		render(CopyAmount, { props: { amount: 100, currency: 'EUR' } });
		// False when the click's default was prevented.
		expect(await fireEvent.click(screen.getByRole('button'))).toBe(false);
	});
});
