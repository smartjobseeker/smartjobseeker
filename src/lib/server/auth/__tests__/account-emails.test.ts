/**
 * The mails around having an account. Each that asks for something has the
 * link to do it, and what a person typed is never read as markup.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('#lib/tools/get-env.ts', () => ({
	getEnv: (key: string, fallback = '') =>
		key === 'SJS_APP_URL_HOST' ? 'https://jobs.example.com' : fallback
}));

import {
	accountExistsMail,
	activationMail,
	inviteMail,
	passwordResetMail,
	signupNotice,
	welcomeMail
} from '../account-emails';

const user = { id: 'u1', email: 'alex.morgan@example.com', name: 'Alex <Morgan>' };

beforeEach(() => vi.clearAllMocks());

describe('passwordResetMail', () => {
	it('carries the reset link, escaped once', () => {
		const mail = passwordResetMail(user, 'https://jobs.example.com/reset?token=t&x=1');
		expect(mail).toMatchObject({ to: user.email, type: 'password_reset', userId: 'u1' });
		expect(mail.html).toContain('href="https://jobs.example.com/reset?token=t&amp;x=1"');
	});
});

describe('welcomeMail', () => {
	it('names the wait for a place only when there is one', () => {
		expect(welcomeMail(user, false).html).toContain('wait for your place');
		expect(welcomeMail(user, true).html).not.toContain('wait for your place');
		expect(welcomeMail(user, true).html).toContain('href="https://jobs.example.com/home"');
	});
});

describe('accountExistsMail', () => {
	it('says what to do about the invite only when there was one', () => {
		const holder = { id: 'u1', email: 'alex@example.com' };
		expect(accountExistsMail(holder, 'alex+2@example.com').html).not.toContain('invite');
		const mail = accountExistsMail(holder, 'alex+2@example.com', { fromInvite: true });
		expect(mail.html).toContain('ask them for a new one');
	});
});

describe('activationMail', () => {
	it('has the way to sign in when the address is confirmed', () => {
		const mail = activationMail(user, true);
		expect(mail).toMatchObject({ to: user.email, type: 'activation', userId: 'u1' });
		expect(mail.html).toContain('href="https://jobs.example.com/login"');
		expect(mail.html).not.toContain('confirm your email address');
	});

	it('asks for the confirmation first when it is not', () => {
		const mail = activationMail(user, false);
		expect(mail.html).toContain('confirm your email address');
		expect(mail.html).not.toContain('/login');
	});
});

describe('signupNotice', () => {
	const opts = { to: 'admin@example.com', instance: 'jobs.example.com', approved: false };

	it('says which instance it is about and links to the account', () => {
		const mail = signupNotice(user, opts);
		expect(mail.to).toBe('admin@example.com');
		expect(mail.subject).toBe('[jobs.example.com] New signup: alex.morgan@example.com');
		expect(mail.html).toContain('href="https://jobs.example.com/admin/users/u1"');
		expect(mail.html).toContain('waiting for your approval');
		expect(mail.html).toContain('Alex &lt;Morgan&gt;');
	});

	it('says so when there is nothing to approve', () => {
		expect(signupNotice(user, { ...opts, approved: true }).html).toContain(
			'Approved automatically'
		);
	});
});

describe('inviteMail', () => {
	it('links to the invite and says how long it is good for', () => {
		const mail = inviteMail({ to: 'a@example.com', token: 'abc', days: 30 });
		expect(mail.html).toContain('href="https://jobs.example.com/signup/invite?token=abc"');
		expect(mail.html).toContain('expires in 30 days');
		expect(mail.html).not.toContain('plan for');
		expect(mail.html).not.toContain('sharing');
	});

	it('says what the product does, for someone who has not heard of it', () => {
		const mail = inviteMail({ to: 'a@example.com', token: 'abc', days: 30 });
		expect(mail.html).toContain('scores each one against your profile');
		expect(mail.html).toContain('the CV and letter');
		// No "the beta is free": self-hosted instances send this mail too.
		expect(mail.html).not.toMatch(/beta|free/i);
	});

	it('names the plan and the devices that come with it', () => {
		const mail = inviteMail({
			to: 'a@example.com',
			token: 'abc',
			days: 30,
			plan: { name: 'seeker', months: 1 },
			devices: { count: 2, from: 'Robin <x>' }
		});
		expect(mail.html).toContain('<strong>seeker</strong> plan for 1 month.');
		expect(mail.html).toContain('Robin &lt;x&gt; is also sharing 2 devices');
	});
});
