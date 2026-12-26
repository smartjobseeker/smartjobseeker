/** Signing in with an unconfirmed address gets a link that works, or the truth about why not. */
import { describe, expect, it, vi } from 'vitest';
import { confirmedURL, sendNewConfirmLink } from './confirm-address.ts';

const email = 'alex.morgan@example.com';

describe('confirmedURL', () => {
	it('lands on the sign-in form, with the page the visitor wanted', () => {
		expect(confirmedURL()).toBe('/login?verified=1');
		expect(confirmedURL(null)).toBe('/login?verified=1');
		expect(confirmedURL('/jobs?sort=top&page=2')).toBe(
			'/login?verified=1&redirect=%2Fjobs%3Fsort%3Dtop%26page%3D2'
		);
	});
});

describe('sendNewConfirmLink', () => {
	it('asks for a link and says where it went', async () => {
		const send = vi.fn().mockResolvedValue({ error: null });
		const result = await sendNewConfirmLink(send, email, '/jobs');
		expect(send).toHaveBeenCalledWith({
			email,
			callbackURL: '/login?verified=1&redirect=%2Fjobs'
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

	it('does not claim a mail that could not be sent', async () => {
		const result = await sendNewConfirmLink(async () => ({ error: { status: 500 } }), email);
		expect(result.sent).toBe(false);
		expect(result.message).toContain("couldn't send");
	});
});
