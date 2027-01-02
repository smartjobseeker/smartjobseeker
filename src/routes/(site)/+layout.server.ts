import type { LayoutServerLoad } from './$types';
import { jobPicksOn } from '#lib/server/job/job-picks.ts';
import { registrationOpen } from '#lib/server/auth/registration.ts';
import { siteIndexingOn, siteOrigin } from '#lib/server/site/indexing.ts';
import { supportAddress } from '#lib/server/support/address.ts';

/**
 * The public site: every page a visitor can read before they have an account.
 * Nothing here needs a session, and nothing here may require one.
 */
export const load: LayoutServerLoad = async () => {
	return {
		registrationOpen: registrationOpen(),
		siteIndexing: siteIndexingOn(),
		siteOrigin: siteOrigin(),
		/** Where to write without signing in; the guide's Getting help prints it. */
		supportEmail: supportAddress(),
		/** The guide leaves out what this server doesn't do. */
		jobPicks: jobPicksOn()
	};
};
