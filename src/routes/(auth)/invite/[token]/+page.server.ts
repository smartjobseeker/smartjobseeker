import type { Actions, PageServerLoad } from './$types';
import { fail, redirect } from '@sveltejs/kit';
import {
	acceptDeviceInvite,
	claimDeviceInvite,
	getDeviceInvite,
	inviterIsAdmin,
	shareClaimedDevice
} from '#lib/server/device-shares.ts';
import { createOrLinkAccount } from '#lib/server/auth/invite-account.ts';
import { isDisposableEmail } from '#lib/server/auth/disposable-email.ts';
import { isAddress } from '#lib/server/email/mailbox.ts';
import { claimMailbox, domainRefusal } from '#lib/server/auth/signup-gate.ts';
import { registrationOpen } from '#lib/server/auth/registration.ts';
import { inviteSignupRateLimiter } from '#lib/server/middleware/rate-limit.ts';
import { acceptedTermsField, recordTermsAcceptance } from '#lib/server/legal/record.ts';
import { termsVersion } from '#lib/server/legal/texts.ts';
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
		loggedIn: !!event.locals.user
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

		// SECURITY: never re-key an existing account from a device invite — the
		// email here is supplied by whoever opened the link, so re-keying would be
		// account takeover. Existing users must log in and accept while signed in.
		//
		// Nor a second account for one mailbox, or more a day than a mail domain
		// has: any account can mint invites, so this would be the way around both
		// (SEC-025).
		const mailbox = await claimMailbox(email);
		if (!mailbox.free) {
			return fail(400, {
				error: mailbox.holder
					? 'This mailbox already has an account. Please log in first, then open this link again to accept.'
					: 'An account is being made for this mailbox already. Please try again in a minute.'
			});
		}

		// One invite, one account: the link is taken before anything is made, so
		// requests racing on the same link get one account between them, and it
		// goes back if the account could not be made.
		const claimed = await claimDeviceInvite(token);
		if (!claimed) {
			return fail(400, { error: 'This invite link is invalid or has expired.' });
		}
		// Counted last, so that a try that makes nothing takes no place of a
		// colleague's.
		const crowded = await domainRefusal(email);
		if (crowded) {
			await claimed.putBack();
			return fail(429, { error: crowded });
		}

		let userId: string;
		try {
			// The host's invite is the approval in the shared-device model, so the
			// new account is approved immediately (no admin gate, no staff/admin).
			({ userId } = await createOrLinkAccount({
				email,
				password,
				flags: { is_approved: true }
			}));
		} catch (e: unknown) {
			await claimed.putBack();
			const message = e instanceof Error ? e.message : 'Failed to create account';
			return fail(400, { error: message });
		}

		await recordTermsAcceptance(userId);

		const result = await shareClaimedDevice(claimed, userId);
		if (!result.success) {
			return fail(400, { error: result.error });
		}

		redirect(302, '/login?invited=1');
	}
};
