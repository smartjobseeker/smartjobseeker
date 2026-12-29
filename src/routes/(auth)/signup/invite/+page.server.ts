import type { Actions, PageServerLoad } from './$types';
import { fail, redirect } from '@sveltejs/kit';
import { dbDirect as db } from '#lib/server/db/index.ts';
import { and, gt, like } from 'drizzle-orm';
import { eq } from 'drizzle-orm';
import { verifications } from '#lib/server/db/schema.ts';
import { createOrLinkAccount, invitedAccount } from '#lib/server/auth/invite-account.ts';
import { acceptedTermsField, recordTermsAcceptance } from '#lib/server/legal/record.ts';
import { termsVersion } from '#lib/server/legal/texts.ts';
import { applyInviteGrants, grantsFromInvitePayload } from '#lib/server/auth/invite-grants.ts';

function findInviteByToken(
	invites: { id: string; identifier: string; value: string }[],
	token: string
) {
	return invites.find((v) => {
		try {
			return JSON.parse(v.value).token === token;
		} catch {
			return false;
		}
	});
}

export const load: PageServerLoad = async (event) => {
	// If already logged in, redirect away
	if (event.locals.user) {
		redirect(302, '/home');
	}

	const token = event.url.searchParams.get('token');
	if (!token) {
		return { valid: false as const, error: 'No invitation token provided.' };
	}

	const invites = await db.query.verifications.findMany({
		where: and(like(verifications.identifier, 'invite:%'), gt(verifications.expiresAt, new Date()))
	});

	const invite = findInviteByToken(invites, token);

	if (!invite) {
		return {
			valid: false as const,
			error: 'This invitation link is invalid or has expired.'
		};
	}

	const data = JSON.parse(invite.value);
	const email = invite.identifier.replace('invite:', '');

	if (data.accountId && !(await invitedAccount(data.accountId, email))) {
		return {
			valid: false as const,
			error: 'This invitation link is invalid or has expired.'
		};
	}

	return {
		valid: true as const,
		termsVersion: termsVersion(),
		email,
		name: data.name || '',
		token
	};
};

export const actions: Actions = {
	default: async (event) => {
		const formData = await event.request.formData();
		const token = formData.get('token') as string;
		const password = formData.get('password') as string;
		const confirmPassword = formData.get('confirm_password') as string;

		if (!token) {
			return fail(400, { error: 'Missing invitation token' });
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

		// Find and validate invite
		const invites = await db.query.verifications.findMany({
			where: and(
				like(verifications.identifier, 'invite:%'),
				gt(verifications.expiresAt, new Date())
			)
		});

		const invite = findInviteByToken(invites, token);

		if (!invite) {
			return fail(400, {
				error: 'This invitation link is invalid or has expired.'
			});
		}

		const data = JSON.parse(invite.value);
		const email = invite.identifier.replace('invite:', '');

		let userId: string;
		try {
			({ userId } = await createOrLinkAccount({
				email,
				password,
				name: data.name,
				flags: {
					is_approved: data.is_approved,
					is_staff: data.is_staff,
					is_admin: data.is_admin
				},
				// The invite went to this address and its token came back from it.
				mailboxProven: true,
				accountId: data.accountId,
				inviteId: invite.id
			}));
		} catch (e: unknown) {
			const message = e instanceof Error ? e.message : 'Failed to set up account';
			return fail(400, { error: message });
		}

		// The invite is used up by now, so a retry is no way out of a failure here.
		// Terms that are not on record are asked for again after sign-in.
		await recordTermsAcceptance(userId).catch((err) =>
			console.error('[invite] Failed to record the accepted terms:', err)
		);

		// Plan / shared devices the inviting admin attached. Best-effort by
		// design: the account is already created, so a device revoked since the
		// invite was minted is reported to the inviter, not to the new user.
		await applyInviteGrants(userId, grantsFromInvitePayload(data));

		// Clean up the invite
		await db.delete(verifications).where(eq(verifications.id, invite.id));

		redirect(302, '/login?invited=1');
	}
};
