import { describe, expect, test } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/svelte';
import MediaUpload from './MediaUpload.svelte';

/**
 * The full-size preview: what closes it and what does not.
 *
 * The backdrop is a real button behind the image rather than a click handler on
 * the dialog wrapper, so it has a keyboard story (Escape, via portalToBody) and
 * the image needs no handler of its own to stay open when clicked.
 */

const openPreview = async () => {
	render(MediaUpload, {
		props: { entityType: 'profile', entityId: 1, field: 'photo', currentUrl: '/uploads/x.png' }
	});
	await fireEvent.click(screen.getByRole('button', { name: 'View full image' }));
};

// ImageLightbox names its dialog after the picture's alt text.
const preview = () => screen.queryByRole('dialog', { name: 'Full preview' });

describe('MediaUpload preview', () => {
	test('a click on the image leaves it open', async () => {
		await openPreview();
		await fireEvent.click(screen.getByAltText('Full preview'));
		expect(preview()).not.toBeNull();
	});

	test('a click on the backdrop closes it', async () => {
		await openPreview();
		const [backdrop] = screen.getAllByRole('button', { name: 'Close preview' });
		await fireEvent.click(backdrop);
		expect(preview()).toBeNull();
	});

	test('Escape closes it', async () => {
		await openPreview();
		await fireEvent.keyDown(window, { key: 'Escape' });
		expect(preview()).toBeNull();
	});
});

describe("MediaUpload's link to the picture's own page", () => {
	const show = (currentUrl: string | null) =>
		render(MediaUpload, {
			props: { entityType: 'profile', entityId: 1, field: 'photo', currentUrl }
		});
	const link = () => screen.queryByRole('link', { name: 'More options' });

	test('is there for a picture from the library', () => {
		const id = '0b5f0a52-6f0e-4b8e-9a55-0d6c6f3b1a11';
		show(`/assets/${id}`);
		expect(link()?.getAttribute('href')).toBe(`/profile/media/shown/${id}`);
	});

	test.each([null, '/uploads/x.png'])('is not there for %s', (url) => {
		show(url);
		expect(link()).toBeNull();
	});

	test('the picker links to the whole library', async () => {
		show(null);
		await fireEvent.click(screen.getByRole('button', { name: 'Choose from library' }));
		const all = screen.getByRole('link', { name: 'Manage all pictures' });
		expect(all.getAttribute('href')).toBe('/profile/media');
	});
});
