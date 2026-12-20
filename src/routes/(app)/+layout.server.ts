import type { LayoutServerLoad } from './$types';
import { requireAuth } from '#lib/server/auth/guards.ts';
import { redirect } from '@sveltejs/kit';
import { getProfilesByUserId } from '#lib/server/profile/user-profiles.ts';
import { getBalance } from '#lib/server/billing/credits.ts';
import { getPaymentIssue } from '#lib/server/billing/subscription.ts';
import { getUnreadCount } from '#lib/server/notifications.ts';
import { dbDirect as db } from '#lib/server/db/index.ts';
import { eq } from 'drizzle-orm';
import { users } from '#lib/server/db/schema.ts';
import { resolveTimeFormat } from '#lib/format-date.ts';
import { mustAcceptTerms } from '#lib/server/legal/gate.ts';
import { specialCategoriesToAsk } from '#lib/server/legal/special-categories.ts';

export const load: LayoutServerLoad = async (event) => {
	// Require authentication - redirects to /login?redirect=<current-path>
	const user = requireAuth(event);
	const adminUser = event.locals.adminUser ?? null;

	// Terms this account has not accepted yet (it predates them, or they
	// changed). Deleting the account stays open: refusing the terms should
	// not take away the way out. So does withdrawing from a purchase, a right
	// the buyer has under the terms they bought on.
	const openWithoutTerms = ['/data/delete', '/billing/withdraw'];
	if (
		mustAcceptTerms(user, !!adminUser) &&
		!openWithoutTerms.some((p) => event.url.pathname.startsWith(p))
	) {
		const redirectTo = encodeURIComponent(event.url.pathname + event.url.search);
		redirect(302, `/accept-terms?redirect=${redirectTo}`);
	}

	const [profiles, specialCategoriesConsent] = await Promise.all([
		getProfilesByUserId(user.id),
		// The consent the CV and document uploads ask for, until it is given
		// (legal/special-categories.ts). Null when there is nothing to ask.
		specialCategoriesToAsk(user.id)
	]);

	// If user has no profiles, redirect to create page
	// But allow certain pages that don't require a profile. Profile import is
	// one: restoring an export archive is how an account that has none yet
	// gets its profile back from another instance, and /profile/create reads
	// only a CV or a JSON.
	const noProfileAllowed = [
		'/profile/create',
		'/data/profile-import',
		'/billing',
		'/contacts',
		'/feedback',
		'/settings'
	];
	if (profiles.length === 0) {
		if (!noProfileAllowed.some((p) => event.url.pathname.startsWith(p))) {
			redirect(302, '/profile/create');
		}

		// Still load user settings for time format / timezone
		const userRecord = await db.query.users.findFirst({
			where: eq(users.id, user.id),
			columns: { timezone: true, time_format: true }
		});

		return {
			user,
			profiles: [],
			selectedProfile: null,
			adminUser,
			rightsWithheld: event.locals.rightsWithheld ?? false,
			creditBalance: undefined,
			paymentIssue: null,
			unreadNotifications: 0,
			specialCategoriesConsent,
			userTimezone: userRecord?.timezone ?? null,
			timeFormat: resolveTimeFormat(userRecord?.time_format ?? null, userRecord?.timezone ?? null)
		};
	}

	// Determine selected profile
	let selectedProfileId: number | null = null;

	// 1. Check URL parameter
	const urlProfileId = event.url.searchParams.get('profile');
	if (urlProfileId) {
		const parsed = parseInt(urlProfileId, 10);
		if (!isNaN(parsed) && profiles.some((p) => p.id === parsed)) {
			selectedProfileId = parsed;
		}
	}

	// 2. Check cookie if no URL param
	if (!selectedProfileId) {
		const cookieProfileId = event.cookies.get('selected_profile_id');
		if (cookieProfileId) {
			const parsed = parseInt(cookieProfileId, 10);
			if (!isNaN(parsed) && profiles.some((p) => p.id === parsed)) {
				selectedProfileId = parsed;
			}
		}
	}

	// 3. Default to first profile
	if (!selectedProfileId) {
		selectedProfileId = profiles[0].id;
	}

	// Only set cookie when the value changed — avoids "Cannot use cookies.set()
	// after the response has been generated" errors with SvelteKit streaming
	const currentCookie = event.cookies.get('selected_profile_id');
	if (currentCookie !== String(selectedProfileId)) {
		event.cookies.set('selected_profile_id', String(selectedProfileId), {
			path: '/',
			maxAge: 60 * 60 * 24 * 365, // 1 year
			httpOnly: true,
			sameSite: 'lax',
			secure: event.url.protocol === 'https:'
		});
	}

	const selectedProfile = profiles.find((p) => p.id === selectedProfileId)!;

	// Start remaining queries in parallel
	const [creditBalance, paymentIssue, unreadNotifications, userRecord] = await Promise.all([
		getBalance(user.id),
		getPaymentIssue(user.id),
		getUnreadCount(user.id),
		db.query.users.findFirst({
			where: eq(users.id, user.id),
			columns: { timezone: true, time_format: true }
		})
	]);

	return {
		user,
		profiles,
		selectedProfile,
		adminUser,
		// The account's admin or staff rights are off until it turns two-step
		// sign-in on: the layout says so, since the admin menu is simply gone.
		rightsWithheld: event.locals.rightsWithheld ?? false,
		creditBalance,
		paymentIssue,
		unreadNotifications,
		specialCategoriesConsent,
		userTimezone: userRecord?.timezone ?? null,
		timeFormat: resolveTimeFormat(userRecord?.time_format ?? null, userRecord?.timezone ?? null)
	};
};
