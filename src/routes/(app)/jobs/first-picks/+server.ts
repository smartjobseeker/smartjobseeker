import { json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { getSelectedProfileId } from '../../profile/utils';
import { firstPicks } from '#lib/server/job/first-picks.ts';

/** GET /jobs/first-picks: how a new profile's first jobs are coming along, for the list they come into. */
export const GET: RequestHandler = async ({ locals, cookies }) => {
	const user = locals.user;
	if (!user) return json({ error: 'Not authenticated' }, { status: 401 });

	const profileId = await getSelectedProfileId(cookies, user.id);
	if (!profileId) return json({ error: 'No profile selected' }, { status: 400 });

	return json(await firstPicks(profileId));
};
