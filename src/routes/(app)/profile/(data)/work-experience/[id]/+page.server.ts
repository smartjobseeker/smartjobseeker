import type { PageServerLoad } from './$types';
import { redirect } from '@sveltejs/kit';
import { dbDirect as db } from '#lib/server/db/index.ts';
import { and, asc, eq } from 'drizzle-orm';
import {
	work_experience_achievements,
	work_experience_project_technologies,
	work_experience_projects,
	work_experience_technologies,
	work_experiences
} from '#lib/server/db/schema.ts';
import {
	getWorkExperienceBannerUrl,
	getWorkExperienceLogoUrl
} from '#lib/utils/entity-media-url.ts';
import { storiesAbout } from '#lib/server/profile/project-stories.ts';

export const load: PageServerLoad = async ({ params, parent }) => {
	const layoutData = await parent();

	if (!layoutData.selectedProfile) {
		redirect(302, '/home');
	}

	const id = parseInt(params.id);
	if (isNaN(id)) {
		redirect(302, '/profile/work-experience');
	}

	const experience = await db.query.work_experiences.findFirst({
		where: and(
			eq(work_experiences.id, id),
			eq(work_experiences.profile_id, layoutData.selectedProfile.id)
		),
		with: {
			work_experience_achievements: {
				orderBy: asc(work_experience_achievements.sort)
			},
			work_experience_technologies: {
				orderBy: asc(work_experience_technologies.sort)
			},
			work_experience_projects: {
				orderBy: asc(work_experience_projects.sort),
				with: {
					work_experience_project_technologies: {
						orderBy: asc(work_experience_project_technologies.sort)
					},
					// Ids only: the list shows how many sources a project has, and the
					// project's own page loads them when it needs to render them.
					profile_document_projects: { columns: { id: true } }
				}
			}
		}
	});

	if (!experience) {
		redirect(302, '/profile/work-experience');
	}

	const logoUrl = getWorkExperienceLogoUrl(experience);
	const bannerUrl = getWorkExperienceBannerUrl(experience);

	return {
		experience,
		logoUrl,
		bannerUrl,
		profileId: layoutData.selectedProfile.id,
		// The interview stories about this role (not its projects': those are on
		// each project's page), and the others that could be linked to it.
		roleStories: await storiesAbout('work_experience', experience.id, layoutData.selectedProfile.id)
	};
};
