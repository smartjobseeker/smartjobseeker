/**
 * PUT /api/interview-stories/[id]/project — set (or clear) the role or project
 * a story is about. The path predates the role link; it was kept rather than
 * renamed because nothing outside this app calls it and the name only
 * undersells it.
 *
 * Its own endpoint rather than a field on the story PUT, because that one
 * replaces every STAR field and a title: linking a story you have already
 * written would have to send the whole story back to change one column, and
 * whatever the client had stale would win.
 *
 * `kind: null` unlinks. Setting one kind clears the others: a story is about
 * one role or project or none, and two links would make "what is this about"
 * a question with two answers.
 */

import { json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { dbDirect as db } from '#lib/server/db/index.ts';
import { and, eq } from 'drizzle-orm';
import { profiles, project_stories } from '#lib/server/db/schema.ts';
import { parseIntParam, requireAuth } from '#lib/server/utils/api-helpers.ts';
import { touchProfile } from '#lib/server/profile/touch-profile.ts';
import {
	projectBelongsToProfile,
	roleBelongsToProfile
} from '#lib/server/profile/project-ownership.ts';
import { interviewStoryLinkSchema, parseBody } from '#lib/server/validation/api-schemas.ts';

export const PUT: RequestHandler = async ({ params, request, locals }) => {
	const user = requireAuth(locals);
	const storyId = parseIntParam(params.id, 'story');

	const { profile_id, kind, project_id } = parseBody(
		interviewStoryLinkSchema,
		await request.json()
	);

	const profile = await db.query.profiles.findFirst({
		where: and(eq(profiles.id, profile_id), eq(profiles.user_id, user.id))
	});
	if (!profile) return json({ error: 'Profile not found' }, { status: 404 });

	const story = await db.query.project_stories.findFirst({
		where: and(eq(project_stories.id, storyId), eq(project_stories.profile_id, profile_id)),
		columns: { id: true }
	});
	if (!story) return json({ error: 'Story not found' }, { status: 404 });

	if (kind !== null) {
		if (project_id === null) {
			return json({ error: 'An id is required to link a story' }, { status: 400 });
		}
		const owned =
			kind === 'work_experience'
				? await roleBelongsToProfile(project_id, profile_id)
				: await projectBelongsToProfile(kind, project_id, profile_id);
		if (!owned) {
			return json(
				{ error: `${kind === 'work_experience' ? 'Role' : 'Project'} not found on this profile` },
				{ status: 400 }
			);
		}
	}

	await db
		.update(project_stories)
		.set({
			work_experience_project_id: kind === 'work_experience_project' ? project_id : null,
			side_project_id: kind === 'side_project' ? project_id : null,
			work_experience_id: kind === 'work_experience' ? project_id : null,
			date_updated: new Date()
		})
		.where(eq(project_stories.id, storyId));

	await touchProfile(profile_id, { printed: false });
	return json({ success: true });
};
