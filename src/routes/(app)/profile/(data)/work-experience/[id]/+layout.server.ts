/**
 * One role: what its header and its tab bar need.
 *
 * Each tab loads what it renders. This loads the role's name and logo, and how
 * much is behind the tabs that hold lists, so a label can say so.
 *
 * Project pages sit under this folder but not under this layout: theirs is
 * `+layout@(data).svelte`, which has a header and tabs of its own.
 */

import type { LayoutServerLoad } from './$types';
import { redirect } from '@sveltejs/kit';
import { and, count, eq, inArray, or } from 'drizzle-orm';
import { dbDirect as db } from '#lib/server/db/index.ts';
import {
	project_stories,
	related_links,
	work_experience_projects,
	work_experiences
} from '#lib/server/db/schema.ts';
import { getWorkExperienceLogoUrl } from '#lib/utils/entity-media-url.ts';
import { roleDetailDep } from '#lib/project-detail.ts';

export const load: LayoutServerLoad = async ({ params, parent, depends }) => {
	const layoutData = await parent();

	if (!layoutData.selectedProfile) {
		redirect(302, '/home');
	}
	const profileId = layoutData.selectedProfile.id;

	const id = parseInt(params.id);
	if (isNaN(id)) {
		redirect(302, '/profile/work-experience');
	}

	// SvelteKit keeps this result while the user moves between the tabs, and
	// nothing it reads is in the URL. The writes it shows invalidate this.
	depends(roleDetailDep(id));

	const role = await db.query.work_experiences.findFirst({
		where: and(eq(work_experiences.id, id), eq(work_experiences.profile_id, profileId)),
		columns: { id: true, name: true, position: true, logo_id: true }
	});

	if (!role) {
		redirect(302, '/profile/work-experience');
	}

	const projectIds = db
		.select({ id: work_experience_projects.id })
		.from(work_experience_projects)
		.where(eq(work_experience_projects.work_experience_id, id));

	const [[{ projectCount }], [{ storyCount }], [{ linkCount }]] = await Promise.all([
		db
			.select({ projectCount: count() })
			.from(work_experience_projects)
			.where(eq(work_experience_projects.work_experience_id, id)),
		// The role's own stories and its projects', as the Stories tab lists them.
		db
			.select({ storyCount: count() })
			.from(project_stories)
			.where(
				and(
					eq(project_stories.profile_id, profileId),
					or(
						eq(project_stories.work_experience_id, id),
						inArray(project_stories.work_experience_project_id, projectIds)
					)
				)
			),
		db
			.select({ linkCount: count() })
			.from(related_links)
			.where(eq(related_links.work_experience_id, id))
	]);

	return {
		role,
		logoUrl: getWorkExperienceLogoUrl(role),
		profileId,
		projectCount,
		storyCount,
		linkCount
	};
};
