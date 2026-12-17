import { afterEach, describe, expect, test, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/svelte';
import ImageLightbox from './ImageLightbox.svelte';

/**
 * The lightbox steps through a set with the arrow keys and its side buttons,
 * and stays a single picture, keys ignored, when the opener gives it no set.
 */

afterEach(() => cleanup());

const base = { src: '/a.png', alt: 'Screenshot 1', onclose: () => {} };

describe('ImageLightbox', () => {
	test('arrow keys and buttons step through a set', async () => {
		const onprev = vi.fn();
		const onnext = vi.fn();
		render(ImageLightbox, {
			...base,
			position: { index: 1, count: 3 },
			onprev,
			onnext
		});

		expect(screen.getByText('2 of 3')).toBeTruthy();
		await fireEvent.keyDown(window, { key: 'ArrowRight' });
		await fireEvent.keyDown(window, { key: 'ArrowLeft' });
		await fireEvent.click(screen.getByLabelText('Next picture'));
		await fireEvent.click(screen.getByLabelText('Previous picture'));
		expect(onnext).toHaveBeenCalledTimes(2);
		expect(onprev).toHaveBeenCalledTimes(2);

		// A browser shortcut such as Alt+Left is not a step.
		await fireEvent.keyDown(window, { key: 'ArrowLeft', altKey: true });
		expect(onprev).toHaveBeenCalledTimes(2);
	});

	test('a single picture has no steps', async () => {
		const onprev = vi.fn();
		const onnext = vi.fn();
		render(ImageLightbox, { ...base, position: { index: 0, count: 1 }, onprev, onnext });

		await fireEvent.keyDown(window, { key: 'ArrowRight' });
		expect(onnext).not.toHaveBeenCalled();
		expect(screen.queryByLabelText('Next picture')).toBeNull();
		expect(screen.queryByText('1 of 1')).toBeNull();
	});

	test('without handlers it is the plain lightbox', async () => {
		render(ImageLightbox, base);
		expect(screen.queryByLabelText('Previous picture')).toBeNull();
	});
});
