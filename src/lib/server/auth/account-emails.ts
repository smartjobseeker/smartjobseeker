/**
 * The mails around having an account: the invite, the welcome, the approval,
 * the password reset, and the note to the operator that someone signed up.
 * Verifying an address is in ./verification-email.ts, two-step sign-in in
 * ./second-factor.ts.
 */

import {
	APP_NAME,
	appLink,
	button,
	details,
	escapeHtml,
	mailHtml
} from '#lib/server/email/layout.ts';
import type { EmailType } from '#lib/server/email/index.ts';

export interface AccountMail {
	to: string;
	subject: string;
	html: string;
	type: EmailType;
	userId?: string;
}

export function passwordResetMail(user: { id: string; email: string }, url: string): AccountMail {
	return {
		to: user.email,
		subject: 'Reset your password',
		html: mailHtml({
			title: 'Reset your password',
			body: `<p>Use the button below to choose a new password. The link works for 1 hour.</p>
        ${button(url, 'Reset password')}
        <p>If you didn't ask for this, you can ignore this email.</p>`
		}),
		type: 'password_reset',
		userId: user.id
	};
}

/** To an account whose address was just confirmed. `approved`: it can be used right away. */
export function welcomeMail(user: { id: string; email: string }, approved: boolean): AccountMail {
	return {
		to: user.email,
		subject: `Welcome to ${APP_NAME}`,
		html: mailHtml({
			title: `Thanks for joining ${APP_NAME}!`,
			body: approved
				? `<p>Your email address is confirmed and your account is ready.</p>
        ${button(appLink('/home'), 'Open the app')}
        <p>New here? <a href="${appLink('/guide/how-it-works')}">How it works</a> shows what to do first.</p>`
				: `<p>Your email address is confirmed. What's left is to <strong>wait for your place</strong>: we're letting people in gradually, and you'll get an email the moment your account is activated.</p>
        <p>There's nothing else you need to do.</p>`
		}),
		type: 'welcome',
		userId: user.id
	};
}

/**
 * To a mailbox that has an account already, when its address, or another one
 * that arrives there, is given for a second. The page says nothing of it, since
 * whoever typed the address may not be the one who reads its mail (SEC-036).
 */
export function accountExistsMail(
	account: { id: string; email: string },
	asked: string,
	opts: { fromInvite?: boolean } = {}
): AccountMail {
	return {
		to: asked,
		subject: `You already have a ${APP_NAME} account`,
		html: mailHtml({
			title: 'You already have an account',
			body: `<p>Someone, probably you, asked to use <strong>${escapeHtml(asked)}</strong> for a ${APP_NAME} account. This mailbox already has one, and there is one account per mailbox.</p>
        <p>Sign in with <strong>${escapeHtml(account.email)}</strong>. If you don't know the password any more, choose "Forgot password" on that page.</p>
        ${button(appLink('/login'), 'Sign in')}
        ${
					opts.fromInvite
						? `<p>You were using an invite to somebody's device. That link works once: ask them for a new one, and open it while you are signed in.</p>`
						: ''
				}
        <p>If you didn't ask for this, you can ignore this email.</p>`
		}),
		type: 'account_exists',
		userId: account.id
	};
}

/**
 * The account is approved, which the welcome promised to say. `verified`: its
 * address is confirmed, so signing in works right away.
 */
export function activationMail(
	user: { id: string; email: string },
	verified: boolean
): AccountMail {
	return {
		to: user.email,
		subject: `Your ${APP_NAME} account is activated`,
		html: mailHtml({
			title: 'Your account is activated',
			body: verified
				? `<p>Your place is ready. Sign in with the email address and password you signed up with.</p>
        ${button(appLink('/login'), 'Sign in')}`
				: `<p>Your place is ready. One step is left: <strong>confirm your email address</strong>. We've sent a new link in a separate message, and you can sign in once you've followed it.</p>`
		}),
		type: 'activation',
		userId: user.id
	};
}

/** The operator's note of a signup, with the way to the account it is about. */
export function signupNotice(
	user: { id: string; email: string; name?: string | null },
	opts: { to: string; instance: string; approved: boolean }
): AccountMail {
	return {
		to: opts.to,
		subject: `[${opts.instance}] New signup: ${user.email}`,
		html: mailHtml({
			title: 'New signup',
			body: `${details([
				['Name', user.name || '(not provided)'],
				['Email', user.email]
			])}
        <p>${
					opts.approved
						? 'Approved automatically (SJS_REGISTRATION_APPROVAL=auto).'
						: 'This account is waiting for your approval.'
				}</p>
        ${button(appLink(`/admin/users/${user.id}`), 'Open the account')}`
		}),
		type: 'admin_notification'
	};
}

export function inviteMail(opts: {
	to: string;
	token: string;
	/** How long the invite can be taken up. */
	days: number;
	/** The plan that comes with it, when one does. */
	plan?: { name: string; months: number };
	/** The devices shared with it, and whose they are. */
	devices?: { count: number; from: string };
	userId?: string;
}): AccountMail {
	const { plan, devices } = opts;
	return {
		to: opts.to,
		subject: `You're invited to ${APP_NAME}`,
		html: mailHtml({
			title: "You've been invited!",
			body: `<p>You've been invited to try ${APP_NAME}. It collects postings from the job boards you use, scores each one against your profile, and helps you write the CV and letter for the ones worth your time.</p>
        ${
					plan
						? `<p>Your account comes with the <strong>${escapeHtml(plan.name)}</strong> plan for ${plan.months} ${plan.months === 1 ? 'month' : 'months'}.</p>`
						: ''
				}
        ${
					devices
						? `<p>${escapeHtml(devices.from)} is also sharing ${devices.count} ${devices.count === 1 ? 'device' : 'devices'} with you, so job imports work straight away.</p>`
						: ''
				}
        <p>Choose a password to set up your account:</p>
        ${button(appLink(`/signup/invite?token=${encodeURIComponent(opts.token)}`), 'Accept invitation')}
        <p>This invitation expires in ${opts.days} days.</p>`
		}),
		type: 'invite',
		userId: opts.userId
	};
}
