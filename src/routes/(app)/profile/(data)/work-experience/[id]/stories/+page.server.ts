import type { PageServerLoad } from './$types';
import { storiesAbout } from '#lib/server/profile/project-stories.ts';

export const load: PageServerLoad = async ({ parent }) => {
	// `parent()` for the role, not `params`: see the projects tab.
	const { role, profileId } = await parent();
	// The interview stories about this role and about its projects, and the
	// others that could be linked to it.
	return storiesAbout('work_experience', role.id, profileId);
};
