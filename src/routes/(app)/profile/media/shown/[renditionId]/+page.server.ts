/**
 * From a picture as a slot shows it to its page in the library. A slot knows
 * only the rendition in its URL, not which picture that was cut from.
 */

import { redirect } from '@sveltejs/kit';
import type { PageServerLoad } from './$types';
import { requireAuth } from '#lib/server/utils/api-helpers.ts';
import { ownedRendition } from '#lib/server/media/serve.ts';

export const load: PageServerLoad = async ({ params, locals }) => {
	const user = requireAuth(locals);
	const owned = await ownedRendition(params.renditionId, user.id);
	redirect(302, owned ? `/profile/media/${owned.item.id}` : '/profile/media');
};
