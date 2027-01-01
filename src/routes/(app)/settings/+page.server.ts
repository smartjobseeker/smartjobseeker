import type { Actions, PageServerLoad } from './$types';
import { fail, redirect } from '@sveltejs/kit';
import { APIError } from 'better-auth/api';
import { auth } from '#lib/server/auth/better-auth.ts';
import { addressToChangeTo } from '#lib/server/auth/confirm-link.ts';
import { requireAuth } from '#lib/server/auth/guards.ts';
import { dbDirect as db } from '#lib/server/db/index.ts';
import { eq } from 'drizzle-orm';
import { users } from '#lib/server/db/schema.ts';

const EMAIL_LINK_GONE =
	"This link doesn't work any more. Change your address again to get a new one.";

export const load: PageServerLoad = async (event) => {
	const user = requireAuth(event);

	const userRecord = await db.query.users.findFirst({
		where: eq(users.id, user.id),
		columns: {
			timezone: true,
			time_format: true,
			twoFactorEnabled: true,
			is_admin: true,
			is_staff: true,
			is_demo: true
		}
	});

	// The link in the mail about a new address opens this page.
	const link = event.url.searchParams.get('confirm-email');
	const change = await addressToChangeTo(link);

	return {
		/** A change of address to confirm, or that its link is worth nothing here. */
		emailChange: change?.userId === user.id ? { token: link, newEmail: change.newEmail } : null,
		emailChangeFailed: link !== null && change?.userId !== user.id,
		// The two-step sign-in card. Not for a demo copy, whose link signs the
		// visitor in with a password they never see. The flags are read from
		// the row and not from the session's user, which has lost them when
		// they are held back (auth/second-factor.ts), and the card has to be
		// able to say that they are.
		secondFactor: userRecord?.is_demo
			? null
			: {
					enabled: !!userRecord?.twoFactorEnabled,
					viewedByAdmin: !!event.locals.adminUser,
					holdsRights: !!userRecord?.is_admin || !!userRecord?.is_staff,
					rightsWithheld: !event.locals.adminUser && (event.locals.rightsWithheld ?? false)
				},
		timezone: userRecord?.timezone ?? null,
		timeFormatRaw: userRecord?.time_format ?? null
	};
};

export const actions: Actions = {
	/**
	 * The last step of a change of address. Only for the account that asked for it,
	 * signed in, so that opening the link is not enough (auth/confirm-link.ts).
	 */
	confirmEmail: async (event) => {
		const user = requireAuth(event);
		if (event.locals.adminUser) {
			return fail(403, { emailError: 'Only the owner of an account can confirm its address.' });
		}
		const token = (await event.request.formData()).get('token');
		const change = await addressToChangeTo(typeof token === 'string' ? token : null);
		if (typeof token !== 'string' || change?.userId !== user.id) {
			return fail(400, { emailError: EMAIL_LINK_GONE });
		}
		try {
			await auth.api.verifyEmail({ query: { token }, headers: event.request.headers });
		} catch (err) {
			if (!(err instanceof APIError)) throw err;
			return fail(400, { emailError: EMAIL_LINK_GONE });
		}
		redirect(303, '/settings');
	}
};
