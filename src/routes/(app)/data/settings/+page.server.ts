import type { Actions, PageServerLoad } from './$types';
import { fail, redirect } from '@sveltejs/kit';
import { requireAuth } from '#lib/server/auth/guards.ts';
import { deleteProfile } from '#lib/server/profile/delete.ts';
import { getProfilesByUserId } from '#lib/server/profile/user-profiles.ts';
import { getSelectedProfileId } from '../../profile/utils';

/** The list this page is opened from, and goes back to. */
const PROFILE_LIST = '/settings/profiles';

/** What the reader types to confirm. A profile without a name goes by the label it has in the app. */
const nameToType = (profile: { name: string | null }) => profile.name?.trim() || 'Unnamed Profile';

/**
 * Deletes one profile, `?id=`, which need not be the open one. The parameter is
 * not `profile`, since that one switches to it. The route is from when this was
 * a settings page; a link without an id gets the list.
 */
export const load: PageServerLoad = async (event) => {
	const user = requireAuth(event);
	const profiles = await getProfilesByUserId(user.id);
	const profile = profiles.find((p) => p.id === Number(event.url.searchParams.get('id')));
	if (!profile) redirect(302, PROFILE_LIST);

	return {
		profileToDelete: { id: profile.id, name: nameToType(profile), title: profile.title },
		isLastProfile: profiles.length <= 1
	};
};

export const actions: Actions = {
	delete: async (event) => {
		const user = requireAuth(event);
		const formData = await event.request.formData();
		const profileId = Number(formData.get('profileId'));

		// Only the user's own are in the list, so this is the ownership check too.
		const profiles = await getProfilesByUserId(user.id);
		const profile = profiles.find((p) => p.id === profileId);
		if (!profile) return fail(404, { error: 'Profile not found' });

		if (String(formData.get('confirmName') ?? '').trim() !== nameToType(profile)) {
			return fail(400, { error: 'Profile name does not match' });
		}

		const next = profiles.find((p) => p.id !== profileId);
		if (!next) return fail(400, { error: 'Cannot delete your last profile' });

		const wasOpen = (await getSelectedProfileId(event.cookies, user.id)) === profileId;

		// Cascades to related records, and unlinks the uploaded bytes those
		// records were the only reference to.
		await deleteProfile(profileId);

		if (!wasOpen) redirect(303, PROFILE_LIST);
		event.cookies.delete('selected_profile_id', { path: '/' });
		redirect(303, `${PROFILE_LIST}?profile=${next.id}`);
	}
};
