import type { PageServerLoad } from './$types';
import { error, redirect } from '@sveltejs/kit';
import { findSites, jobSources } from '#lib/server/import-tasks/daily-picks-sources.ts';
import { dailyPicks } from '#lib/server/import-tasks/daily-picks.ts';
import { isDemoAccount } from '#lib/server/utils/api-helpers.ts';

const PAGE = 25;
const MOST = 500;

/** The daily jobs: their settings, and the sites and boards they come from. */
export const load: PageServerLoad = async ({ parent, url }) => {
	const { selectedProfile, user } = await parent();
	if (!selectedProfile || !user) redirect(302, '/home');

	const picks = isDemoAccount(user) ? null : await dailyPicks(selectedProfile.id, user.id);
	if (!picks) error(404, 'Not found');

	const search = (url.searchParams.get('q') ?? '').trim().slice(0, 100);
	const shown = Math.min(MOST, Math.max(PAGE, Number(url.searchParams.get('show')) || PAGE));
	const { boards, careerSites } = await jobSources();
	const found = findSites(careerSites, search);

	return {
		profileId: selectedProfile.id,
		picks,
		boards,
		careers: {
			/** All of them, whatever was searched for. */
			companies: careerSites.length,
			openings: careerSites.reduce((sum, site) => sum + site.openings, 0),
			found: found.length,
			sites: found
				.slice(0, shown)
				.map(({ id, name, url, openings }) => ({ id, name, url, openings }))
		},
		search,
		/** How many to show next, or null when that is all there is or may be. */
		more: found.length > shown && shown < MOST ? Math.min(MOST, shown + PAGE * 2) : null
	};
};
