import type { PageServerLoad } from './$types';
import { adminLoad } from '#lib/server/auth/guards.ts';

export const load: PageServerLoad = adminLoad(async ({ params }) => {
	return {
		profileId: parseInt(params.profileId)
	};
});
