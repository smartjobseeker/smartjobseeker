import type { Actions, PageServerLoad } from './$types';
import { fail, redirect } from '@sveltejs/kit';
import {
	acceptDeviceInvite,
	claimDeviceInvite,
	getDeviceInvite,
	holdInvite,
	inviterIsAdmin
} from '#lib/server/device-shares.ts';
import { createOrLinkAccount, hashPassword } from '#lib/server/auth/invite-account.ts';
import { isDisposableEmail } from '#lib/server/auth/disposable-email.ts';
import { isAddress } from '#lib/server/email/mailbox.ts';
import {
	ADDRESS_TOO_LONG,
	addressTooLong,
	claimMailbox,
	tellMailbox
} from '#lib/server/auth/signup-gate.ts';
import { SIGNUPS_FULL_MESSAGE, takeSignupPlace } from '#lib/server/auth/signup-room.ts';
import { registrationOpen } from '#lib/server/auth/registration.ts';
import { inviteSignupRateLimiter } from '#lib/server/middleware/rate-limit.ts';
import { acceptedTermsField, recordTermsAcceptance } from '#lib/server/legal/record.ts';
import { termsVersion } from '#lib/server/legal/texts.ts';
import {
	turnstileConfigured,
	turnstileSiteKey,
	verifyTurnstileToken
} from '#lib/server/auth/turnstile.ts';
import { clientAddress } from '#lib/server/net/forwarded-address.ts';

export const load: PageServerLoad = async (event) => {
	const token = event.params.token;
	const invite = await getDeviceInvite(token);

	if (!invite) {
		return {
			valid: false as const,
			error: 'This invite link is invalid or has expired.'
		};
	}

	return {
		valid: true as const,
		termsVersion: termsVersion(),
		inviterName: invite.inviterName,
		deviceName: invite.deviceName,
		loggedIn: !!event.locals.user,
		turnstileSiteKey: turnstileConfigured() ? turnstileSiteKey() : null
	};
};

export const actions: Actions = {
	default: async (event) => {
		const token = event.params.token;

		// Logged-in users accept in one tap — no account step.
		if (event.locals.user) {
			const result = await acceptDeviceInvite(token, event.locals.user.id);
			if (!result.success) {
				return fail(400, { error: result.error });
			}
			redirect(303, '/jobs/import/devices');
		}

		// Logged-out: create a NEW account, then accept. This is a way to an
		// account that does not pass the signup endpoint's gate, so it keeps the
		// parts of that gate an invite does not stand in for.
		if (!(await inviteSignupRateLimiter.consumeKey(clientAddress(event) ?? 'unknown'))) {
			return fail(429, { error: 'Too many attempts from here. Please try again later.' });
		}
		const formData = await event.request.formData();
		const email = (formData.get('email') as string | null)?.trim() ?? '';
		const password = formData.get('password') as string;
		const confirmPassword = formData.get('confirm_password') as string;

		if (!isAddress(email)) {
			return fail(400, { error: 'A valid email is required' });
		}
		// Before anything is looked up, as on the sign-up page (SEC-118).
		if (addressTooLong(email)) return fail(400, { error: ADDRESS_TOO_LONG });
		if (!password || password.length < 8) {
			return fail(400, { error: 'Password must be at least 8 characters' });
		}
		if (password !== confirmPassword) {
			return fail(400, { error: 'Passwords do not match' });
		}
		if (!acceptedTermsField(formData)) {
			return fail(400, { error: 'Please accept the terms of service and privacy policy.' });
		}
		if (isDisposableEmail(email)) {
			return fail(400, {
				error: "Please use an address you'll keep: disposable email addresses can't be used here."
			});
		}

		// Validate the invite up front so we don't create an account for a dead link.
		const invite = await getDeviceInvite(token);
		if (!invite) {
			return fail(400, {
				error: 'This invite link is invalid or has expired.'
			});
		}

		// While registration is closed, an invite makes an account only when an
		// admin sent it. Any account can mint invites, so otherwise "closed" would
		// mean "closed unless someone with an account passes a link on". Someone
		// who has an account already can still accept: that is the branch above.
		if (!registrationOpen() && !(await inviterIsAdmin(invite.inviterId))) {
			return fail(403, {
				error:
					'New accounts cannot be made here at the moment. If you already have one, log in first, then open this link again to accept.'
			});
		}

		// Each account made here mails an address somebody typed, as a sign-up does.
		const captcha = formData.get('cf-turnstile-response');
		const human = await verifyTurnstileToken(
			typeof captcha === 'string' ? captcha : null,
			clientAddress(event)
		);
		if (!human.success) {
			return fail(400, { error: 'Captcha verification failed. Please try again.' });
		}

		// SECURITY: never re-key an existing account from a device invite — the
		// email here is supplied by whoever opened the link, so re-keying would be
		// account takeover. Existing users must log in and accept while signed in.
		//
		// Nor a second account for one mailbox: any account can mint invites, so
		// this would be the way around it (SEC-025). A mail domain's number for the
		// day is counted when the address is confirmed.
		const mailbox = await claimMailbox(email);
		if (!mailbox.free && !mailbox.holder) {
			return fail(400, {
				error: 'An account is being made for this mailbox already. Please try again in a minute.'
			});
		}

		// One invite, one account: the link is taken before anything is made, so
		// requests racing on the same link get one account between them, and it
		// goes back if the account could not be made.
		const claimed = await claimDeviceInvite(token);
		if (!claimed) {
			return fail(400, { error: 'This invite link is invalid or has expired.' });
		}

		// Each of these sends a mail, like a sign-up.
		if (!(await takeSignupPlace())) {
			await claimed.putBack();
			return fail(429, { error: SIGNUPS_FULL_MESSAGE });
		}

		// The page says the same as for a new account, after the same work, and the
		// mailbox hears that it has one: whoever typed the address may not be the
		// one who reads its mail (SEC-119).
		if (mailbox.holder) {
			await hashPassword(password);
			await holdInvite(claimed, null);
			tellMailbox(mailbox.holder, email, { fromInvite: true });
			redirect(302, '/login?invited=1');
		}

		let userId: string;
		try {
			({ userId } = await createOrLinkAccount({ email, password }));
		} catch (e: unknown) {
			await claimed.putBack();
			// What went wrong can tell more about the address than this page may say.
			console.error('[invite] Failed to create an account from a device invite:', e);
			return fail(400, { error: 'The account could not be made. Please try again.' });
		}

		await recordTermsAcceptance(userId);

		// The host's invite is the approval in the shared-device model. Both it and
		// the device come once the address is confirmed (auth/better-auth.ts).
		await holdInvite(claimed, userId);

		redirect(302, '/login?invited=1');
	}
};
