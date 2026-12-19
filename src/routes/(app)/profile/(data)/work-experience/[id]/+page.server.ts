import type { PageServerLoad } from './$types';
import { redirect } from '@sveltejs/kit';
import { dbDirect as db } from '#lib/server/db/index.ts';
import { and, asc, eq } from 'drizzle-orm';
import {
	work_experience_achievements,
	work_experience_technologies,
	work_experiences
} from '#lib/server/db/schema.ts';

/**
 * The role's Details tab: the fields, its technologies and its achievements.
 * The other tabs load their own; the layout has the header and the ownership
 * check, which this repeats in its query rather than trusting `params`.
 */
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
			}
		}
	});

	if (!experience) {
		redirect(302, '/profile/work-experience');
	}

	return { experience };
};
