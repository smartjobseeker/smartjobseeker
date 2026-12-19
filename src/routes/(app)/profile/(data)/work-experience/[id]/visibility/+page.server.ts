import type { PageServerLoad } from './$types';
import { redirect } from '@sveltejs/kit';
import { asc, eq } from 'drizzle-orm';
import { dbDirect as db } from '#lib/server/db/index.ts';
import { work_experience_achievements, work_experiences } from '#lib/server/db/schema.ts';
import {
	getWorkExperienceBannerUrl,
	getWorkExperienceLogoUrl
} from '#lib/utils/entity-media-url.ts';

export const load: PageServerLoad = async ({ parent }) => {
	// `parent()` for the role, not `params`: see the projects tab.
	const { role } = await parent();

	const experience = await db.query.work_experiences.findFirst({
		where: eq(work_experiences.id, role.id),
		columns: {
			id: true,
			summary: true,
			tags: true,
			featured: true,
			featured_summary: true,
			featured_result: true,
			logo_id: true,
			banner_id: true
		},
		// The first one only: the featured card falls back to its first sentence.
		with: {
			work_experience_achievements: {
				columns: { description: true },
				orderBy: asc(work_experience_achievements.sort),
				limit: 1
			}
		}
	});
	// Gone between the layout's read and this one.
	if (!experience) redirect(302, '/profile/work-experience');

	return {
		experience,
		logoUrl: getWorkExperienceLogoUrl(experience),
		bannerUrl: getWorkExperienceBannerUrl(experience)
	};
};
