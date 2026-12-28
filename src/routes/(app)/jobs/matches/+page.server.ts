import { redirect } from '@sveltejs/kit';
import type { PageServerLoad } from './$types';

// The old Job Matches link opens the Top matches tab: the best and freshest
// first, whatever the scores are. A score floor here sent a new profile, whose
// scores were all below it, to an empty list that asked them to clear filters
// they never set.
export const load: PageServerLoad = async ({ url }) => {
	const params = new URLSearchParams(url.search);
	params.set('sort', 'top');
	redirect(302, `/jobs?${params.toString()}`);
};
