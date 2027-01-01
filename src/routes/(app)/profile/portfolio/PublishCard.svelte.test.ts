import { render, screen } from '@testing-library/svelte';
import { expect, it } from 'vitest';
import PublishCard from './PublishCard.svelte';

const show = (data: { canIndex: boolean; publishedThemeId: number | null }) =>
	render(PublishCard, {
		data: {
			themes: [{ id: 1, name: 'Plain' }],
			versions: [{ id: 2, name: 'Main', slug: 'main' }],
			profileSlug: 'alex-morgan',
			publishedVersionId: 2,
			...data
		} as never
	});

const note = () => screen.queryByText(/found in search engines/);

it('says that a live site is not in search engines on the free plan', () => {
	show({ canIndex: false, publishedThemeId: 1 });
	expect(note()).not.toBeNull();
});

it('says nothing of it on a paid plan, or before there is a site', () => {
	show({ canIndex: true, publishedThemeId: 1 }).unmount();
	expect(note()).toBeNull();
	show({ canIndex: false, publishedThemeId: null });
	expect(note()).toBeNull();
});
