import type { Actions } from './$types';
import { fail, isHttpError, redirect } from '@sveltejs/kit';
import { requireAuth } from '#lib/server/auth/guards.ts';
import { importSlots, withImportTurn } from '#lib/server/export/import-slots.ts';
import { consumeUploadQuota } from '#lib/server/middleware/rate-limit.ts';
import { duplicateProfile } from '#lib/server/profile/duplicate.ts';
import { profileQuotaFailure } from '#lib/server/profile/quota.ts';
import { getProfilesByUserId } from '#lib/server/profile/user-profiles.ts';

export const actions: Actions = {
	/** Copies one of the account's profiles and switches to the copy. */
	duplicate: async (event) => {
		const user = requireAuth(event);
		return withImportTurn(user.id, async () => {
			const formData = await event.request.formData();
			const profileId = Number(formData.get('profileId'));

			// Only the user's own are in the list, so this is the ownership check too.
			const profiles = await getProfilesByUserId(user.id);
			if (!profiles.some((p) => p.id === profileId)) {
				return fail(404, { error: 'Profile not found' });
			}
			const refused = await profileQuotaFailure(user.id);
			if (refused) return refused;
			// Not an upload, but it fills the same disk (SEC-021).
			if ((await consumeUploadQuota(user.id)) !== null) {
				return fail(429, {
					error: 'You have made a lot of copies in a short time. Please try again later.'
				});
			}

			// It holds the profile's files in memory, as an import does.
			const release = await importSlots.take();
			let copyId: number;
			try {
				copyId = await duplicateProfile(profileId, user.id);
			} catch (e) {
				// Over one of the plan's limits, with nothing changed.
				if (isHttpError(e)) return fail(e.status, { error: e.body.message });
				console.error(`Duplicating profile ${profileId} failed:`, e);
				return fail(500, { error: 'The profile could not be copied. Nothing was changed.' });
			} finally {
				release();
			}
			redirect(303, `/settings/profiles?profile=${copyId}`);
		});
	}
};
