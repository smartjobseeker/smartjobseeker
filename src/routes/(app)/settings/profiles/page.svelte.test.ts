import { beforeEach, expect, test, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/svelte';
import type { ComponentProps } from 'svelte';

const { goto } = vi.hoisted(() => ({ goto: vi.fn() }));
vi.mock('$app/navigation', () => ({ goto }));
vi.mock('$app/forms', () => ({ enhance: () => ({}) }));

const { default: ProfilesPage } = await import('./+page.svelte');

const alex = { id: 1, name: 'Alex Morgan', title: 'Developer', slug: 'alex-morgan' };
const freelance = { id: 2, name: 'Alex Freelance', title: null, slug: 'alex-freelance' };

function open(profiles: unknown[] = [alex, freelance], form: unknown = null) {
	render(ProfilesPage, {
		data: { profiles, selectedProfile: alex },
		form
	} as unknown as ComponentProps<typeof ProfilesPage>);
}
const menuOf = (name: string) => screen.getByRole('button', { name: `Options for ${name}` });

beforeEach(() => goto.mockClear());

test('marks the selected profile, and that one alone', () => {
	open();
	expect(screen.getByText('Currently selected').closest('li')?.textContent).toContain(
		'Alex Morgan'
	);
});

test('opens a profile to read in a new tab, by its address and without switching', () => {
	open();
	const view = screen.getByRole('link', { name: 'View Alex Freelance in a new tab' });
	expect(view.getAttribute('href')).toBe('/p/alex-freelance/complete');
	expect(view.getAttribute('target')).toBe('_blank');
});

test('switches from the menu of a profile that is not selected', async () => {
	open();
	await fireEvent.click(menuOf('Alex Morgan'));
	expect(screen.queryByRole('button', { name: 'Switch to this profile' })).toBeNull();

	await fireEvent.click(menuOf('Alex Freelance'));
	await fireEvent.click(screen.getByRole('button', { name: 'Switch to this profile' }));
	expect(goto).toHaveBeenCalledExactlyOnceWith('/settings/profiles?profile=2');
});

test('keeps deleting and duplicating in the menu, which Escape closes', async () => {
	open();
	expect(screen.queryByRole('link', { name: 'Delete Alex Freelance' })).toBeNull();
	await fireEvent.click(menuOf('Alex Freelance'));
	expect(screen.getByRole('link', { name: 'Delete Alex Freelance' }).getAttribute('href')).toBe(
		'/data/settings?id=2'
	);
	const form = screen.getByRole('button', { name: 'Duplicate' }).closest('form');
	expect(form?.getAttribute('action')).toBe('?/duplicate');
	expect(new FormData(form!).get('profileId')).toBe('2');

	await fireEvent.keyDown(window, { key: 'Escape' });
	expect(screen.queryByRole('button', { name: 'Duplicate' })).toBeNull();
});

test('offers an only profile to duplicate, not to delete', async () => {
	open([alex]);
	await fireEvent.click(menuOf('Alex Morgan'));
	expect(screen.getByRole('button', { name: 'Duplicate' })).toBeTruthy();
	expect(screen.queryByRole('link', { name: 'Delete Alex Morgan' })).toBeNull();
});

test('says why a copy was refused', () => {
	open(undefined, { error: 'Plan is full' });
	expect(screen.getByRole('alert').textContent).toBe('Plan is full');
});
