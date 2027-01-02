/** Signing in with an unconfirmed address gets a link that works, or the truth about why not. */
import { describe, expect, it, vi } from 'vitest';
import { confirmedURL, LINKS_FULL, sendNewConfirmLink } from './confirm-address.ts';

const email = 'alex.morgan@example.com';

describe('confirmedURL', () => {
	it('lands on the sign-in form, with the page the visitor wanted', () => {
		expect(confirmedURL()).toBe('/login');
		expect(confirmedURL(null)).toBe('/login');
		expect(confirmedURL('/jobs?sort=top&page=2')).toBe(
			'/login?redirect=%2Fjobs%3Fsort%3Dtop%26page%3D2'
		);
	});
});

describe('sendNewConfirmLink', () => {
	it('asks for a link and says where it went', async () => {
		const send = vi.fn().mockResolvedValue({ error: null });
		const result = await sendNewConfirmLink(send, email, '/jobs');
		expect(send).toHaveBeenCalledWith({
			email,
			callbackURL: '/login?redirect=%2Fjobs'
		});
		expect(result.sent).toBe(true);
		expect(result.message).toContain(`sent a new link to ${email}`);
	});

	it('points to the link already sent when too many were asked for', async () => {
		const result = await sendNewConfirmLink(async () => ({ error: { status: 429 } }), email);
		expect(result.sent).toBe(false);
		expect(result.message).toContain('in a minute');
		expect(result.message).not.toContain('sent a new link');
	});

	it('says that no links are left today, and not to try in a minute', async () => {
		const error = { status: 503, code: LINKS_FULL };
		const result = await sendNewConfirmLink(async () => ({ error }), email);
		expect(result.sent).toBe(false);
		expect(result.message).toContain('in a few hours');
	});

	it('does not claim a mail that could not be sent', async () => {
		const result = await sendNewConfirmLink(async () => ({ error: { status: 500 } }), email);
		expect(result.sent).toBe(false);
		expect(result.message).toContain("couldn't send");
	});
});
