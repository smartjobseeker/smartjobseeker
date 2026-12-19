import type { PageServerLoad } from './$types';
import { redirect } from '@sveltejs/kit';
import { eq } from 'drizzle-orm';
import { dbDirect as db } from '#lib/server/db/index.ts';
import { work_experiences } from '#lib/server/db/schema.ts';
import { getWorkExperienceBannerUrl } from '#lib/utils/entity-media-url.ts';

/** The banner; the logo comes with the layout, whose header shows it. */
export const load: PageServerLoad = async ({ parent }) => {
	// `parent()` for the role, not `params`: see the projects tab.
	const { role } = await parent();

	const experience = await db.query.work_experiences.findFirst({
		where: eq(work_experiences.id, role.id),
		columns: { banner_id: true }
	});
	// Gone between the layout's read and this one.
	if (!experience) redirect(302, '/profile/work-experience');

	return { bannerUrl: getWorkExperienceBannerUrl(experience) };
};
