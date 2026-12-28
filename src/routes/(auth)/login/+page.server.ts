import type { PageServerLoad } from './$types';
import { redirectIfAuthenticated } from '#lib/server/auth/guards.ts';
import { registrationOpen } from '#lib/server/auth/registration.ts';
import { featureTeaserFor, safeRedirectPath } from '#lib/feature-teasers.ts';
import { supportAddress } from '#lib/server/support/address.ts';
import { DELETION_GRACE_DAYS } from '#lib/server/account/delete.ts';

export const load: PageServerLoad = async (event) => {
	// The page `requireAuth` sent the visitor here from. Only a path on this
	// site: the value is put in the address bar by whoever wrote the link.
	const wanted = safeRedirectPath(event.url.searchParams.get('redirect'));
	const redirectTo = wanted || '/home';
	redirectIfAuthenticated(event, redirectTo);

	return {
		redirectTo,
		// Only a page the visitor asked for: `/home` is where everyone lands.
		wanted,
		teaser: featureTeaserFor(wanted),
		registrationOpen: registrationOpen(),
		// The email confirmation link lands here (signup's `callbackURL`), and
		// better-auth appends `error` to it when the token was bad.
		verified: event.url.searchParams.has('verified'),
		verifyError: event.url.searchParams.get('error'),
		// An invite was just taken up (`/signup/invite`, `/invite/[token]`): the
		// account exists and has the password just chosen.
		invited: event.url.searchParams.has('invited'),
		// An account was just deleted from `/data/delete`, which signed it out.
		deleted: event.url.searchParams.has('deleted'),
		graceDays: DELETION_GRACE_DAYS,
		// Where someone locked out of two-step sign-in writes to. The support
		// address only: this page is public, and an operator's own address is
		// not ours to print on it.
		supportEmail: supportAddress()
	};
};
