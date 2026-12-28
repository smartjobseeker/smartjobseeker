/**
 * The profile row an import writes to: its name, slug and fields, and clearing it first.
 */
import { eq, and, isNull, ne } from 'drizzle-orm';
import { dbDirect } from '#lib/server/db/index.ts';
import {
	profiles,
	highlights,
	education,
	languages,
	profile_field_variants,
	references,
	certificates,
	project_stories,
	cheat_sheets,
	posts,
	tech_skill_categories,
	tech_skills,
	work_experiences,
	work_experience_achievements,
	work_experience_technologies,
	work_experience_projects,
	work_experience_project_technologies,
	side_projects,
	side_project_achievements,
	side_project_technologies,
	profile_versions,
	profile_version_extensions,
	applications,
	application_letters,
	application_questions,
	people
} from '#lib/server/db/schema.ts';
import { deleteProfileDocuments } from '../import-documents';
import { deleteProfileTranslations } from '../import-translations';
import { deleteProfilePresentationTemplates } from '../import-templates';
import { detachDocuments } from './kept-work';
import type { ExportData, ExportedProfileData } from '../types';

/**
 * Generate a unique profile name by appending a number suffix if needed.
 */
export async function getUniqueProfileName(
	baseName: string,
	userId: string,
	excludeProfileId?: number
): Promise<string> {
	const whereClause = excludeProfileId
		? and(eq(profiles.user_id, userId), ne(profiles.id, excludeProfileId))
		: eq(profiles.user_id, userId);

	const existingNames = await dbDirect.query.profiles.findMany({
		where: whereClause,
		columns: { name: true }
	});
	const nameSet = new Set(existingNames.map((r) => r.name));

	if (!nameSet.has(baseName)) {
		return baseName;
	}

	let suffix = 2;
	while (nameSet.has(`${baseName} ${suffix}`)) suffix++;
	return `${baseName} ${suffix}`;
}

/** What an archive can put back beside the CV itself. */
export interface ArchiveBrings {
	documents: boolean;
	templates: boolean;
	/** Stories and cheat sheets. */
	stories: boolean;
	posts: boolean;
	/** With their letters, answers, people and the versions made for them. */
	applications: boolean;
}

/**
 * A key an archive does not have means it was made without that, by a profile
 * export or by one from before the thing existed. It does not mean there were
 * none, so what the profile has of it stays.
 */
export function whatArchiveBrings(data: ExportData, hasDocumentTexts: boolean): ArchiveBrings {
	const full = data.scope === 'full' ? data : null;
	return {
		// Their text is in the archive's files: a manifest alone restores nothing.
		documents: Boolean(data.documents?.length && hasDocumentTexts),
		templates: Boolean(data.resume_templates?.length),
		stories: full !== null,
		posts: full?.posts !== undefined,
		applications: full?.applications !== undefined
	};
}

/**
 * Clear the child records an overwrite import is about to replace.
 *
 * Only ever delete what the payload can put back. `importFullAccountEntities`
 * runs for `scope: 'full'` alone, so anything it restores must be deleted under
 * the same condition — otherwise a profile-scope import silently empties tables
 * it never carried. That asymmetry is what cost the salary expectations below.
 * So what goes beside the CV itself is named, by `whatArchiveBrings`. What stays
 * but names a row deleted here is the caller's to point at the new ones
 * (kept-work.ts).
 */
export async function deleteProfileChildren(
	profileId: number,
	brings: ArchiveBrings
): Promise<void> {
	// Documents first — the ones hanging off a work experience would otherwise
	// survive their parent as unattached rows (ON DELETE SET NULL), and the
	// others go with their project whether or not the archive has them.
	if (brings.documents) await deleteProfileDocuments(profileId);
	else await detachDocuments(profileId);

	// Sidecars keyed by entity id: stale rows would point at recreated entities.
	await deleteProfileTranslations(profileId);
	if (brings.templates) await deleteProfilePresentationTemplates(profileId);

	// Delete simple child records
	await dbDirect.delete(highlights).where(eq(highlights.profile_id, profileId));
	await dbDirect.delete(education).where(eq(education.profile_id, profileId));
	await dbDirect.delete(languages).where(eq(languages.profile_id, profileId));
	await dbDirect
		.delete(profile_field_variants)
		.where(eq(profile_field_variants.profile_id, profileId));
	await dbDirect.delete(references).where(eq(references.profile_id, profileId));
	await dbDirect.delete(certificates).where(eq(certificates.profile_id, profileId));
	if (brings.stories) {
		await dbDirect.delete(project_stories).where(eq(project_stories.profile_id, profileId));
		await dbDirect.delete(cheat_sheets).where(eq(cheat_sheets.profile_id, profileId));
	}
	if (brings.posts) await dbDirect.delete(posts).where(eq(posts.profile_id, profileId));
	// The `salary_expectations` table was retired on 2026-09-22, finishing what the
	// April 2026 salary overhaul started: that overhaul moved the salary payload to
	// the profile-level `salary_settings` fields and stopped writing the table, and
	// nothing read it afterwards. An archive taken before then still carries a
	// `salary_expectations` key; it is simply ignored now, which loses nothing that
	// `salary_settings` does not already carry.

	// Delete tech skills (need to delete skills before categories)
	const techCats = await dbDirect.query.tech_skill_categories.findMany({
		where: eq(tech_skill_categories.profile_id, profileId),
		columns: { id: true }
	});
	for (const cat of techCats) {
		await dbDirect.delete(tech_skills).where(eq(tech_skills.category_id, cat.id));
	}
	await dbDirect
		.delete(tech_skill_categories)
		.where(eq(tech_skill_categories.profile_id, profileId));

	// Delete work experiences and children
	const workExps = await dbDirect.query.work_experiences.findMany({
		where: eq(work_experiences.profile_id, profileId),
		columns: { id: true }
	});
	for (const we of workExps) {
		await dbDirect
			.delete(work_experience_achievements)
			.where(eq(work_experience_achievements.work_experience_id, we.id));
		await dbDirect
			.delete(work_experience_technologies)
			.where(eq(work_experience_technologies.work_experience_id, we.id));
		const projects = await dbDirect.query.work_experience_projects.findMany({
			where: eq(work_experience_projects.work_experience_id, we.id),
			columns: { id: true }
		});
		for (const proj of projects) {
			await dbDirect
				.delete(work_experience_project_technologies)
				.where(eq(work_experience_project_technologies.work_experience_project_id, proj.id));
		}
		await dbDirect
			.delete(work_experience_projects)
			.where(eq(work_experience_projects.work_experience_id, we.id));
	}
	await dbDirect.delete(work_experiences).where(eq(work_experiences.profile_id, profileId));

	// Delete side projects and children
	const sideProjs = await dbDirect.query.side_projects.findMany({
		where: eq(side_projects.profile_id, profileId),
		columns: { id: true }
	});
	for (const sp of sideProjs) {
		await dbDirect
			.delete(side_project_achievements)
			.where(eq(side_project_achievements.side_project_id, sp.id));
		await dbDirect
			.delete(side_project_technologies)
			.where(eq(side_project_technologies.side_project_id, sp.id));
	}
	await dbDirect.delete(side_projects).where(eq(side_projects.profile_id, profileId));

	// Delete profile versions and extensions. A version made for an application
	// travels with it, and stays when the applications do.
	const replaced = and(
		eq(profile_versions.profile_id, profileId),
		brings.applications ? undefined : isNull(profile_versions.application_id)
	);
	const vers = await dbDirect.query.profile_versions.findMany({
		where: replaced,
		columns: { id: true }
	});
	for (const v of vers) {
		await dbDirect
			.delete(profile_version_extensions)
			.where(eq(profile_version_extensions.extender_id, v.id));
		await dbDirect
			.delete(profile_version_extensions)
			.where(eq(profile_version_extensions.extended_id, v.id));
	}
	await dbDirect.delete(profile_versions).where(replaced);

	// Delete applications and children — full-account payloads only, for the same
	// reason as the stories above. Deleting a profile's whole application history
	// on an import that cannot restore a single row of it is the worst version of
	// this mistake available in this function.
	if (brings.applications) {
		const apps = await dbDirect.query.applications.findMany({
			where: eq(applications.profile_id, profileId),
			columns: { id: true }
		});
		for (const app of apps) {
			await dbDirect
				.delete(application_letters)
				.where(eq(application_letters.application_id, app.id));
			await dbDirect
				.delete(application_questions)
				.where(eq(application_questions.application_id, app.id));
		}
		await dbDirect.delete(applications).where(eq(applications.profile_id, profileId));
		// And the people who were on them, who are on nothing now.
		await dbDirect.delete(people).where(eq(people.profile_id, profileId));
	}
}

/**
 * Build profile update data object
 */
export function buildProfileUpdateData(p: ExportedProfileData, name: string) {
	return {
		name,
		title: p.title || null,
		location: p.location || null,
		country_code: p.country_code || null,
		place: p.place ?? null,
		phone_number: p.phone_number || null,
		email_address: p.email_address || null,
		personal_website: p.personal_website || null,
		linkedin_profile: p.linkedin_profile || null,
		github_profile: p.github_profile || null,
		stackoverflow_profile: p.stackoverflow_profile || null,
		npm_profile: p.npm_profile || null,
		pypi_profile: p.pypi_profile || null,
		signal_profile: p.signal_profile || null,
		whatsapp_number: p.whatsapp_number || null,
		telegram_username: p.telegram_username || null,
		subtitle: p.subtitle || null,
		core_stack: p.core_stack || null,
		headline: p.headline || null,
		summary: p.summary || null,
		about_me_text: p.about_me_text || null,
		looking_for_text: p.looking_for_text || null,
		nationality: p.nationality || null,
		location_url: p.location_url || null,
		location_timezone: p.location_timezone || null,
		meta_image_url: p.meta_image_url || null,
		dev_start_year: p.dev_start_year ?? null,
		python_js_start_year: p.python_js_start_year ?? null,
		remote_start_year: p.remote_start_year ?? null,
		company_name: p.company_name || null,
		street_address: p.street_address || null,
		postal_code: p.postal_code || null,
		city: p.city || null,
		vat_id: p.vat_id || null,
		kvk_number: p.kvk_number || null,
		business_activities: p.business_activities || null,
		// The photo's slot is filled later, from the archive's media library or,
		// in an older archive, its media files (import-media.ts).
		date_updated: new Date()
	};
}

/**
 * Generate a unique slug from a name
 */
export async function generateUniqueSlug(name: string): Promise<string> {
	const baseSlug = name
		.toLowerCase()
		.replace(/[^a-z0-9]+/g, '-')
		.replace(/(^-|-$)/g, '');

	let slugSuffix = 0;
	let finalSlug = baseSlug;

	while (true) {
		const existing = await dbDirect.query.profiles.findFirst({
			where: eq(profiles.slug, finalSlug)
		});
		if (!existing) break;
		slugSuffix++;
		finalSlug = `${baseSlug}-${slugSuffix}`;
	}

	return finalSlug;
}
