import { json, error } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { readLiveStamp } from '#lib/server/live-stamp.ts';

/**
 * GET /api/live — whether the bell or the changes feed has anything new.
 *
 * Polled by open tabs (`live-updates.svelte.ts`), so it reads a few counts and
 * nothing else. The profile is the selected one; `readLiveStamp` checks it is
 * theirs.
 */
export const GET: RequestHandler = async ({ locals, cookies }) => {
	const user = locals.user;
	if (!user) error(401, 'Not authenticated');

	const selected = Number(cookies.get('selected_profile_id'));
	const profileId = Number.isInteger(selected) && selected > 0 ? selected : null;

	return json(await readLiveStamp(user.id, profileId), {
		headers: { 'cache-control': 'no-store' }
	});
};
