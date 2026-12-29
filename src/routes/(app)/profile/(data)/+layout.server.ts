import type { LayoutServerLoad } from './$types';
import { count, eq } from 'drizzle-orm';
import { dbDirect as db } from '#lib/server/db/index.ts';
import {
	education,
	profiles,
	tech_skill_categories,
	tech_skills,
	work_experiences
} from '#lib/server/db/schema.ts';
import { profileTabAttention } from '#lib/profile-completeness.ts';

/**
 * Which profile tabs need filling in first (`profileTabAttention`), for the
 * dots on the tab bar.
 */
export const load: LayoutServerLoad = async ({ parent, url }) => {
	// Read so that this runs again on every move between the tabs: a skill
	// added on Skills takes its tab's dot away once the user goes on to the
	// next one. Without it a layout load runs once, when the profile opens.
	void url.pathname;

	const { selectedProfile } = await parent();
	if (!selectedProfile) return { tabAttention: {} };
	const profileId = selectedProfile.id;

	const [profile, [skills], [roles], [schools]] = await Promise.all([
		db.query.profiles.findFirst({ where: eq(profiles.id, profileId), columns: { name: true } }),
		db
			.select({ n: count() })
			.from(tech_skills)
			.innerJoin(tech_skill_categories, eq(tech_skill_categories.id, tech_skills.category_id))
			.where(eq(tech_skill_categories.profile_id, profileId)),
		db
			.select({ n: count() })
			.from(work_experiences)
			.where(eq(work_experiences.profile_id, profileId)),
		db.select({ n: count() }).from(education).where(eq(education.profile_id, profileId))
	]);

	return {
		tabAttention: profileTabAttention({
			hasName: Boolean(profile?.name?.trim()),
			skillCount: skills?.n ?? 0,
			hasWorkExperience: (roles?.n ?? 0) > 0,
			hasEducation: (schools?.n ?? 0) > 0
		})
	};
};
