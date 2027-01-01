import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/svelte';

const refreshAll = vi.hoisted(() => vi.fn());
vi.mock('$app/navigation', () => ({ refreshAll }));

import OpenInvites from './OpenInvites.svelte';

const answer = vi.fn();
beforeEach(() => {
	vi.clearAllMocks();
	vi.stubGlobal('fetch', answer);
});
afterEach(() => vi.unstubAllGlobals());

const invites = [
	{
		id: 'invite-1',
		deviceName: 'Home NAS',
		createdAt: new Date('2026-01-10'),
		expiresAt: new Date('2026-01-17'),
		used: false
	}
];

it('shows nothing without open invites', () => {
	render(OpenInvites, { invites: [] });
	expect(screen.queryByRole('heading')).toBeNull();
});

it('says which one was used and waits for an address', () => {
	render(OpenInvites, { invites: [{ ...invites[0], used: true }] });
	expect(screen.getByText(/waiting for them to confirm/)).toBeTruthy();
});

it('cancels the one that is clicked', async () => {
	answer.mockResolvedValue(Response.json({ success: true }));
	render(OpenInvites, { invites });
	expect(screen.getByText('Home NAS')).toBeTruthy();
	await fireEvent.click(screen.getByRole('button', { name: 'Cancel invite' }));
	await vi.waitFor(() => expect(refreshAll).toHaveBeenCalledOnce());
	expect(answer).toHaveBeenCalledExactlyOnceWith(
		'/api/device-shares/invite',
		expect.objectContaining({ method: 'DELETE', body: '{"id":"invite-1"}' })
	);
});

it('says so when it was used already', async () => {
	answer.mockResolvedValue(
		Response.json({ error: 'That invite was used or has expired already.' }, { status: 404 })
	);
	render(OpenInvites, { invites });
	await fireEvent.click(screen.getByRole('button', { name: 'Cancel invite' }));
	expect((await screen.findByRole('alert')).textContent).toContain('used or has expired');
});
