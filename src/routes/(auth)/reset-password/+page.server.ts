import type { PageServerLoad } from './$types';

/**
 * Where the link in a password reset mail ends up, signed in or not.
 *
 * Unlike the other sign-in pages it does not send a signed-in visitor to the
 * app: the browser that opens the mail often still has a session, and then the
 * link led to the dashboard without a word about the password.
 */
export const load: PageServerLoad = async (event) => {
	return { token: event.url.searchParams.get('token') };
};
