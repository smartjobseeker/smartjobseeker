import type { LayoutServerLoad } from './$types';
import { registrationOpen } from '#lib/server/auth/registration.ts';
import { siteIndexingOn, siteOrigin } from '#lib/server/site/indexing.ts';

/**
 * The public site: every page a visitor can read before they have an account.
 * Nothing here needs a session, and nothing here may require one.
 */
export const load: LayoutServerLoad = async () => {
	return {
		registrationOpen: registrationOpen(),
		siteIndexing: siteIndexingOn(),
		siteOrigin: siteOrigin()
	};
};
