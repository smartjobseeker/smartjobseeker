/**
 * Where an app sends someone to be let in.
 *
 * The same decision Connected Apps asks for, reached from the other side: there
 * the person makes a key and carries it to the app, here the app sends the
 * person and gets the access carried back. Which profile, what it may do and
 * what it may see are chosen on this page and nowhere in the link, so an app
 * cannot ask for more than the person reads.
 */

import type { Actions, PageServerLoad } from './$types';
import { error, fail, redirect } from '@sveltejs/kit';
import type { RequestEvent } from '@sveltejs/kit';
import { requireAuth } from '#lib/server/auth/guards.ts';
import { mustAcceptTerms } from '#lib/server/legal/gate.ts';
import { isMcpReadScope, isMcpScope } from '#lib/server/mcp/keys.ts';
import { answerUrl, checkAuthorizeRequest } from '#lib/server/mcp/oauth/authorize.ts';
import { createAuthorizationCode } from '#lib/server/mcp/oauth/grants.ts';
import { redirectPlace } from '#lib/server/mcp/oauth/redirect-uris.ts';
import { oauthConsentRateLimiter } from '#lib/server/middleware/rate-limit.ts';
import { getProfilesByUserId } from '#lib/server/profile/user-profiles.ts';

/**
 * Who is answering, for the page and for its form alike: a form action runs
 * before any load, and this route is outside the `(app)` group whose writes
 * the request hook checks.
 */
async function whoAnswers(event: RequestEvent) {
	const user = requireAuth(event);
	if (event.locals.adminUser) {
		error(403, 'An admin cannot connect an app to someone else’s account.');
	}
	if (mustAcceptTerms(user, false)) {
		const back = encodeURIComponent(event.url.pathname + event.url.search);
		redirect(302, `/accept-terms?redirect=${back}`);
	}
	if (!(await oauthConsentRateLimiter.consumeKey(user.id))) {
		error(429, 'Too many tries in a short time. Wait a minute and try again.');
	}
	return user;
}

export const load: PageServerLoad = async (event) => {
	const user = await whoAnswers(event);
	const check = await checkAuthorizeRequest(event.url);
	if (!check.ok) return { problem: check.message };

	const { client, redirectUri } = check.request;
	const profiles = await getProfilesByUserId(user.id);
	const remembered = Number(event.cookies.get('selected_profile_id'));
	return {
		problem: null,
		app: { name: client.name, verifiedHost: client.verifiedHost },
		returnsTo: redirectPlace(redirectUri),
		email: user.email,
		profiles: profiles.map((profile) => ({ id: profile.id, name: profile.name })),
		selectedProfileId: profiles.some((profile) => profile.id === remembered)
			? remembered
			: (profiles[0]?.id ?? null)
	};
};

export const actions: Actions = {
	/**
	 * Hands the address back to the page instead of redirecting to it. The page
	 * policy's `form-action 'self'` also covers where a form's answer redirects,
	 * so a browser would block the trip back to the app.
	 */
	default: async (event) => {
		const user = await whoAnswers(event);
		// The link is still in the address, and is checked again rather than
		// trusted for having been checked when the page opened.
		const check = await checkAuthorizeRequest(event.url);
		if (!check.ok) return fail(400, { error: check.message });

		const form = await event.request.formData();
		if (form.get('decision') !== 'allow') {
			return { returnTo: answerUrl(check.request, { error: 'access_denied' }, event.url) };
		}

		const scope = String(form.get('scope') ?? '');
		const readScope = String(form.get('read_scope') ?? '');
		const profileId = Number(form.get('profile_id'));
		if (!isMcpScope(scope)) return fail(400, { error: 'Pick what the app is allowed to do.' });
		if (!isMcpReadScope(readScope)) return fail(400, { error: 'Pick what the app may see.' });
		if (!Number.isInteger(profileId)) return fail(400, { error: 'Pick a profile.' });

		const code = await createAuthorizationCode({
			userId: user.id,
			profileId,
			scope,
			readScope,
			name: check.request.client.name,
			clientId: check.request.client.id,
			redirectUri: check.request.redirectUri,
			codeChallenge: check.request.codeChallenge
		});
		if (!code) return fail(400, { error: 'That profile is not yours.' });
		return { returnTo: answerUrl(check.request, { code }, event.url) };
	}
};
