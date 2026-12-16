import type { Actions, PageServerLoad } from './$types';
import { fail, redirect } from '@sveltejs/kit';
import { dbDirect as db } from '#lib/server/db/index.ts';
import { profile_tokens, profile_versions } from '#lib/server/db/schema.ts';
import { and, asc, eq, isNull } from 'drizzle-orm';
import { getSelectedProfileId } from '../../utils';
import {
	DEFAULT_FORMAT,
	DEFAULT_VIEW_MODE,
	isValidFormat,
	isValidViewMode
} from '#lib/profile-tokens.ts';

/** The link, if its version is one of this profile's. */
async function ownedToken(id: number, profileId: number) {
	const token = await db.query.profile_tokens.findFirst({ where: eq(profile_tokens.id, id) });
	if (!token) return null;
	const version = await db.query.profile_versions.findFirst({
		where: and(
			eq(profile_versions.id, token.profile_version),
			eq(profile_versions.profile_id, profileId)
		)
	});
	return version ? { token, version } : null;
}

export const load: PageServerLoad = async ({ params, parent }) => {
	const layoutData = await parent();

	if (!layoutData.selectedProfile) {
		redirect(302, '/home');
	}

	const id = parseInt(params.id);
	const owned = isNaN(id) ? null : await ownedToken(id, layoutData.selectedProfile.id);
	if (!owned) {
		redirect(302, '/profile/share');
	}

	// Library only, as on the list: a link points at a document the applicant
	// maintains, not at one application's working copy.
	const versions = await db.query.profile_versions.findMany({
		where: and(
			eq(profile_versions.profile_id, layoutData.selectedProfile.id),
			isNull(profile_versions.application_id)
		),
		orderBy: asc(profile_versions.name)
	});

	return {
		token: { ...owned.token, version: owned.version },
		versions,
		profileSlug: layoutData.selectedProfile.slug
	};
};

export const actions: Actions = {
	update: async ({ request, locals, cookies, params }) => {
		const user = locals.user;
		if (!user) {
			return fail(401, { error: 'Not authenticated' });
		}

		const profileId = await getSelectedProfileId(cookies, user.id);
		if (!profileId) {
			return fail(400, { error: 'No profile selected' });
		}

		const id = parseInt(params.id);
		const owned = isNaN(id) ? null : await ownedToken(id, profileId);
		if (!owned) {
			return fail(403, { error: 'Not authorized' });
		}
		const existingToken = owned.token;

		const formData = await request.formData();
		const name = formData.get('name') as string;
		const notes = formData.get('notes') as string;
		const profile_version = formData.get('profile_version') as string;
		const format = formData.get('format') as string;
		const view_mode = formData.get('view_mode') as string;
		const visit_limit = formData.get('visit_limit') as string;
		const expires_at = formData.get('expires_at') as string;
		const status = formData.get('status') as string;

		// If changing version, verify the new version belongs to this profile
		let newVersionId = existingToken.profile_version;
		if (profile_version) {
			const newVersion = await db.query.profile_versions.findFirst({
				where: and(
					eq(profile_versions.id, parseInt(profile_version)),
					eq(profile_versions.profile_id, profileId)
				)
			});
			if (!newVersion) {
				return fail(400, { error: 'Invalid profile version' });
			}
			newVersionId = newVersion.id;
		}

		await db
			.update(profile_tokens)
			.set({
				name: name?.trim() || null,
				notes: notes?.trim() || null,
				profile_version: newVersionId,
				format: format && isValidFormat(format) ? format : existingToken.format || DEFAULT_FORMAT,
				view_mode:
					view_mode && isValidViewMode(view_mode)
						? view_mode
						: existingToken.view_mode || DEFAULT_VIEW_MODE,
				visit_limit: visit_limit ? parseInt(visit_limit) : null,
				expires_at: expires_at ? new Date(expires_at) : null,
				status: status || 'published',
				date_updated: new Date()
			})
			.where(eq(profile_tokens.id, id));

		return { success: true };
	}
};
