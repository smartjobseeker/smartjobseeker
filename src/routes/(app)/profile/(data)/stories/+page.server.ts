/**
 * Stories: every interview story on the profile, grouped by what it is about.
 *
 * Stories used to live in Interview Prep, beside the cheat sheets, while the
 * roles and projects they describe were here; this is the one place to read
 * them all before an interview. Each role and project page also shows its own.
 * See planning/STORIES-ON-THE-PROFILE.md in sjs-ops.
 */

import type { PageServerLoad } from './$types';
import { redirect } from '@sveltejs/kit';
import { profileStoryGroups } from '#lib/server/profile/project-stories.ts';

export const load: PageServerLoad = async ({ parent }) => {
	const { selectedProfile } = await parent();
	if (!selectedProfile) redirect(302, '/home');

	return {
		groups: await profileStoryGroups(selectedProfile.id),
		profileId: selectedProfile.id,
		// Label for the assistant's "I can see this page" chip. The context itself
		// is resolved server-side from the route; see ai-chat/chat-context.ts.
		chatContext: { label: 'Stories' }
	};
};
