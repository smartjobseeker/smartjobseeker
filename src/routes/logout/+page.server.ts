import { redirect } from '@sveltejs/kit';
import type { Actions, PageServerLoad } from './$types';
import { auth } from '#lib/server/auth/better-auth.ts';

/**
 * Asks, and signs nobody out: any page can make a browser open an address, so a
 * GET never changes a session (SEC-039). The app's own buttons post to the action.
 */
export const load: PageServerLoad = ({ locals }) => {
	if (!locals.session) redirect(302, '/');
};

export const actions: Actions = {
	default: async (event) => {
		if (event.locals.session) {
			await auth.api.signOut({
				headers: event.request.headers
			});
		}

		// Redirect to home
		redirect(303, '/');
	}
};
