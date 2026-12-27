import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/svelte';
import ProfileUrlCard from './ProfileUrlCard.svelte';

const refreshAll = vi.hoisted(() => vi.fn());
vi.mock('$app/navigation', () => ({ refreshAll }));

const fetch = vi.fn();
beforeEach(() => {
	fetch.mockReset().mockResolvedValue(new Response('{}'));
	refreshAll.mockReset().mockResolvedValue(undefined);
	vi.stubGlobal('fetch', fetch);
});
afterEach(() => vi.unstubAllGlobals());

const box = () => screen.getByLabelText<HTMLInputElement>('Profile URL');
const button = () => screen.getByRole<HTMLButtonElement>('button', { name: 'Save' });
const type = (value: string) => fireEvent.input(box(), { target: { value } });

it('saves nothing until asked, and warns about the links already sent', async () => {
	render(ProfileUrlCard, { props: { profileId: 7, slug: 'alex-morgan' } });
	expect(button().disabled).toBe(true);
	expect(screen.queryByText(/stop working/)).toBeNull();

	await type('alex-m');
	expect(screen.queryByText(/stop working/)).not.toBeNull();
	expect(fetch).not.toHaveBeenCalled();

	await fireEvent.click(button());
	await waitFor(() => expect(refreshAll).toHaveBeenCalledOnce());
	expect(JSON.parse(fetch.mock.calls[0][1].body)).toEqual({ slug: 'alex-m' });
});

it('does not save an empty address', async () => {
	render(ProfileUrlCard, { props: { profileId: 7, slug: 'alex-morgan' } });
	await type('  ');
	expect(button().disabled).toBe(true);
});

it('says why an address was refused, and keeps what was typed', async () => {
	fetch.mockResolvedValue(
		new Response(JSON.stringify({ message: 'This URL slug is already taken' }), { status: 400 })
	);
	render(ProfileUrlCard, { props: { profileId: 7, slug: 'alex-morgan' } });
	await type('taken');
	await fireEvent.click(button());
	expect((await screen.findByRole('alert')).textContent).toContain('already taken');
	expect(box().value).toBe('taken');
});
