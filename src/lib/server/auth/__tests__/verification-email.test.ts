/**
 * better-auth sends both signup verification and an email change through one
 * hook, passing the new address as `user.email` for a change. These pin which
 * mail each gets: the change mail went unsent for as long as it was set on a
 * better-auth option that no longer existed.
 */
import { describe, expect, it } from 'vitest';
import { emailChangeNotice, verificationMail } from '../verification-email';

const LINK = 'https://example.com/api/auth/verify-email?token=t&callbackURL=%2Fsettings';

describe('verificationMail', () => {
	it('verifies a signup address with the generic mail', () => {
		const mail = verificationMail({ id: 'u1', email: 'ann@example.com' }, LINK, 'ann@example.com');

		expect(mail).toMatchObject({
			to: 'ann@example.com',
			subject: 'Verify your email address',
			type: 'verification',
			userId: 'u1'
		});
		expect(mail.html).toContain('removed after 14 days');
	});

	it('names the new address when it differs from the stored one', () => {
		const mail = verificationMail({ id: 'u1', email: 'new@example.com' }, LINK, 'old@example.com');

		expect(mail).toMatchObject({
			to: 'new@example.com',
			subject: 'Verify your new email address',
			type: 'email_change',
			userId: 'u1'
		});
		expect(mail.html).toContain('<strong>new@example.com</strong>');
	});

	it('treats an address that differs only in case as the same one', () => {
		const mail = verificationMail({ id: 'u1', email: 'Ann@Example.com' }, LINK, 'ann@example.com');

		expect(mail.type).toBe('verification');
	});

	it('falls back to the generic mail when there is no stored row', () => {
		expect(verificationMail({ id: 'u1', email: 'ann@example.com' }, LINK, null).type).toBe(
			'verification'
		);
	});

	it('escapes what it puts in the HTML', () => {
		const mail = verificationMail({ id: 'u1', email: 'a<b>@example.com' }, LINK, 'old@example.com');

		expect(mail.html).toContain('a&lt;b&gt;@example.com');
		expect(mail.html).toContain('href="https://example.com/api/auth/verify-email?token=t&amp;');
	});
});

/**
 * The address being left hears about the change too. The change is confirmed
 * from the new address alone, so this is the only word the old one gets
 * before it stops being the way in.
 */
describe('emailChangeNotice', () => {
	it('goes to the stored address and names the new one', () => {
		const notice = emailChangeNotice({ id: 'u1', email: 'new@example.com' }, 'old@example.com');

		expect(notice?.to).toBe('old@example.com');
		expect(notice?.html).toContain('new@example.com');
		// A kind of mail that is not counted, so that it always goes out.
		expect(notice?.type).toBe('security_notice');
	});

	it('carries no link: there is nothing in it to click', () => {
		const notice = emailChangeNotice({ id: 'u1', email: 'new@example.com' }, 'old@example.com');
		expect(notice?.html).not.toContain('href=');
	});

	it('is not sent for a signup verification', () => {
		expect(emailChangeNotice({ id: 'u1', email: 'a@example.com' }, 'a@example.com')).toBeNull();
		expect(emailChangeNotice({ id: 'u1', email: 'A@Example.com' }, 'a@example.com')).toBeNull();
		expect(emailChangeNotice({ id: 'u1', email: 'a@example.com' }, null)).toBeNull();
	});

	it('escapes the new address', () => {
		const notice = emailChangeNotice({ id: 'u1', email: 'a<b>@example.com' }, 'old@example.com');
		expect(notice?.html).toContain('a&lt;b&gt;@example.com');
	});
});
