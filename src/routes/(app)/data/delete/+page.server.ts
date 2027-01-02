import type { Actions, PageServerLoad } from './$types';
import { fail, redirect } from '@sveltejs/kit';
import { dbDirect as db } from '#lib/server/db/index.ts';
import { count, eq } from 'drizzle-orm';
import { profiles } from '#lib/server/db/schema.ts';
import {
	DELETION_GRACE_DAYS,
	requestAccountDeletion,
	SubscriptionCancelError
} from '#lib/server/account/delete.ts';
import { getBalance } from '#lib/server/billing/credits.ts';
import { getExtraUsage } from '#lib/server/billing/plans.ts';
import { passUntil } from '#lib/server/billing/passes.ts';
import { getActiveSubscription } from '#lib/server/billing/subscription.ts';

export const load: PageServerLoad = async ({ locals }) => {
	const user = locals.user;
	if (!user) redirect(302, '/login');

	const [{ profileCount }] = await db
		.select({ profileCount: count() })
		.from(profiles)
		.where(eq(profiles.user_id, user.id));

	// Deleting ends a paid plan on the spot with nothing refunded, so the page
	// says so before the button. One we gave costs nothing to lose.
	const subscription = await getActiveSubscription(user.id);
	const paidUntil =
		(await passUntil(user.id)) ??
		(subscription.kind === 'subscription' ? subscription.currentPeriodEnd : null);

	// Extra usage that was bought and not spent goes with the account too.
	// Shown in euros, the way it was sold; the user never sees a credit.
	const extraUsage = getExtraUsage();
	const { extra } = await getBalance(user.id);
	const extraUsageLeft =
		extraUsage && extra > 0 ? `€${(extra / extraUsage.creditsPerEuro).toFixed(2)}` : null;

	return {
		email: user.email,
		profileCount,
		paidUntil,
		extraUsageLeft,
		graceDays: DELETION_GRACE_DAYS,
		// Demo accounts are reaped by their link's TTL and have no password to
		// re-authenticate with; deleting one by hand would leave the link pointing
		// at nothing.
		isDemo: (user as { is_demo?: boolean }).is_demo === true
	};
};

export const actions: Actions = {
	request: async ({ request, locals }) => {
		const user = locals.user;
		if (!user) return fail(401, { error: 'Not authenticated' });
		if ((user as { is_demo?: boolean }).is_demo) {
			return fail(400, { error: 'Demo accounts expire on their own and cannot be deleted here.' });
		}

		const formData = await request.formData();
		const confirmEmail = (formData.get('confirmEmail') as string | null)?.trim();

		if (confirmEmail !== user.email) {
			return fail(400, { error: 'Email address does not match' });
		}

		try {
			await requestAccountDeletion(user.id, { by: 'user' });
		} catch (err) {
			if (!(err instanceof SubscriptionCancelError)) throw err;
			console.error('[account-delete] subscription cancel failed', err.cause);
			return fail(503, {
				error:
					'We could not cancel your subscription just now, so your account has not been deleted. Please try again in a few minutes.'
			});
		}

		// The request revoked every session, this one included, so there is
		// nothing to redirect back into, and `/deletion-pending` (which reads
		// the signed-in user) would only bounce to a bare sign-in page. The
		// sign-in page says what just happened instead.
		redirect(303, '/login?deleted');
	}
};
