/**
 * Import export data (v2.0 format)
 */

import { eq, and, ne } from 'drizzle-orm';
import { freeSlug } from '#lib/server/posts/slug.ts';
import { relinkPostImages } from '#lib/server/posts/image-links.ts';
import { dbDirect } from '#lib/server/db/index.ts';
import { seeableJobByUrl } from '#lib/server/jobs/job-access.ts';
import {
	profiles,
	highlights,
	education,
	languages,
	profile_field_variants,
	profile_field_variant_templates,
	references,
	certificate_skills,
	certificates,
	project_stories,
	cheat_sheets,
	posts,
	post_images,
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
	related_links,
	profile_versions,
	profile_version_extensions,
	applications,
	application_letters,
	application_media,
	application_questions,
	application_records,
	jobs,
	people
} from '#lib/server/db/schema.ts';
import { generateVersionPdfs } from '#lib/server/profile/generate-version-pdfs.ts';
import { toDateString } from '#lib/tools/date-utils.ts';
import { asWorkMode } from '#lib/work-mode.ts';
import {
	deleteProfileDocuments,
	emptyCreatedProjectIds,
	importDocuments,
	type CreatedProjectIds
} from './import-documents';
import {
	deleteProfileTranslations,
	emptyCreatedTranslationIds,
	importTranslations,
	resolveTranslationEntity,
	type CreatedTranslationIds
} from './import-translations';
import { deleteProfilePresentationTemplates, importResumeTemplates } from './import-templates';
import {
	deleteProfileMediaLibrary,
	emptyMediaLibraryIdMaps,
	importMediaLibrary,
	restoreItemTemplates,
	templateKey,
	restoreProjectGalleries,
	restoreSlotRenditions,
	type GallerySource,
	type MediaLibraryIdMaps
} from './import-media-library';
import { legacyNoteEntries } from './legacy-notes';
import { importJob, newJobImportContext } from './import-jobs';
import { CHEAT_SHEET_COLUMNS, STORY_COLUMNS } from './export-columns';
import { listOf, restored } from './export-rows';
import { entityAtPosition } from './entity-map';
import {
	importApplication,
	importTextHistory,
	type AccountWorkContext
} from './import-account-work';
import { parseLinkInput } from '#lib/server/profile/related-links.ts';
import { salaryFromExport, storedEmployed, storedFreelance } from '#lib/salary/settings.ts';
import type {
	ExportData,
	ExportedApplication,
	ExportedCheatSheet,
	ExportedProfileData,
	ExportedProjectStory,
	ExportedRelatedLink,
	FullExportData
} from './types';
import {
	certificateFilesByName,
	restoreCertificateFiles
} from '#lib/server/profile/certificate-file.ts';

// Helper to convert JSON value for database insert
function toJsonValue(value: unknown): unknown | undefined {
	if (value === null || value === undefined) return undefined;
	return value as unknown;
}

interface ImportOptions {
	overwriteProfileId?: number;
	/** Extracted document text from the archive, keyed by archive path. Without
	 *  it, documents in the manifest are skipped rather than imported empty. */
	documentTexts?: Map<string, string>;
	/** CV template asset bytes from the archive, keyed by archive path. */
	templateAssets?: Map<string, Buffer>;
	/** The media library's originals and renditions from the archive, keyed by archive path. */
	libraryFiles?: Map<string, Buffer>;
	/** What is attached to a full account's applications, keyed by archive path. */
	applicationFiles?: Map<string, Buffer>;
}

interface ImportResult {
	profileId: number;
	profileName: string;
	mediaPathMapping: Map<string, string>;
	/** Slots this import filled from the archive's media library (`slotKey`). */
	librarySlots: Set<string>;
	documentsImported: number;
	translationsImported: number;
	templatesImported: number;
	applicationsImported: number;
	/** Jobs not applied to that the payload carried (`jobs`). */
	jobsImported: number;
	/**
	 * The id each imported row was given, by its position in the payload. Read
	 * beside the export's `entityPositions` by a same-database copy
	 * (`entity-map.ts`).
	 */
	createdIds: CreatedTranslationIds;
}

/**
 * Generate a unique profile name by appending a number suffix if needed.
 */
async function getUniqueProfileName(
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

/**
 * Import export data into the database
 */
export async function importExportData(
	data: ExportData,
	userId: string,
	options: ImportOptions = {}
): Promise<ImportResult> {
	const { overwriteProfileId, documentTexts, templateAssets, libraryFiles, applicationFiles } =
		options;
	// The library comes back only with its files: rows without originals are
	// nothing to restore.
	const library = data.media_library && libraryFiles ? data.media_library : null;
	const p = data.profile;

	let profileId: number;
	let finalName: string;
	// Certificate files the overwrite would otherwise drop: the payload carries
	// none. See `certificateFilesByName`.
	let keptCertificateFiles: Map<string, string[]> | null = null;

	// Track old path -> new path mapping for media files
	const mediaPathMapping = new Map<string, string>();

	if (overwriteProfileId) {
		// Overwrite existing profile - delete all child records first
		const existingProfile = await dbDirect.query.profiles.findFirst({
			where: and(eq(profiles.id, overwriteProfileId), eq(profiles.user_id, userId))
		});

		if (!existingProfile) {
			throw new Error('Profile not found or not owned by user');
		}

		// Clear the child records this payload is able to replace
		keptCertificateFiles = await certificateFilesByName(overwriteProfileId);
		await deleteProfileChildren(overwriteProfileId, data.scope);
		// The library only when the archive brings one to put back.
		if (library) await deleteProfileMediaLibrary(overwriteProfileId);

		// Generate unique name (excluding self)
		const baseName = p.name || existingProfile.name || 'Imported Profile';
		finalName = await getUniqueProfileName(baseName, userId, overwriteProfileId);

		// Update the profile
		await dbDirect
			.update(profiles)
			// An overwrite replaces what every stored PDF printed.
			.set({ ...buildProfileUpdateData(p, finalName), printed_updated: new Date() })
			.where(eq(profiles.id, overwriteProfileId));

		profileId = overwriteProfileId;
	} else {
		// Create new profile
		const baseName = p.name || 'Imported Profile';
		finalName = await getUniqueProfileName(baseName, userId);

		// Generate unique slug
		const finalSlug = await generateUniqueSlug(finalName);

		const [profile] = await dbDirect
			.insert(profiles)
			.values({
				user_id: userId,
				is_default: false,
				slug: finalSlug,
				...buildProfileUpdateData(p, finalName),
				date_created: new Date()
			})
			.returning();

		profileId = profile.id;
	}

	// Import profile-related entities
	const { projectIds, translationIds } = await importProfileEntities(
		profileId,
		p,
		mediaPathMapping
	);
	if (keptCertificateFiles) await restoreCertificateFiles(profileId, keptCertificateFiles);

	// The media library, and the slots that show its pictures. Before the
	// applications, whose records name renditions, and the templates, whose
	// theme slots may too.
	let mediaMaps: MediaLibraryIdMaps = emptyMediaLibraryIdMaps();
	let librarySlots = new Set<string>();
	if (library && libraryFiles) {
		mediaMaps = await importMediaLibrary(profileId, library, libraryFiles);
		librarySlots = await restoreSlotRenditions(
			mediaMaps,
			slotSources(p, profileId, translationIds)
		);
		await restoreProjectGalleries(mediaMaps, gallerySources(p, translationIds));
	}

	// Import full account data if scope is "full"
	let applicationsImported = 0;
	let jobsImported = 0;
	if (data.scope === 'full') {
		({ applicationsImported, jobsImported } = await importFullAccountEntities(
			profileId,
			userId,
			data as FullExportData,
			mediaMaps,
			{ profileId, created: translationIds, files: applicationFiles }
		));
	}

	// Uploaded documents. Their text lives in the archive, so a JSON-only import
	// has nothing to restore even when the manifest is present.
	let documentsImported = 0;
	if (data.documents?.length && documentTexts) {
		documentsImported = await importDocuments(profileId, data.documents, documentTexts, projectIds);
	}

	// Translation overlay — plain text, so it restores from a JSON import too.
	let translationsImported = 0;
	if (data.translations?.length) {
		translationsImported = await importTranslations(profileId, data.translations, translationIds);
	}

	// CV templates. Config restores either way; the images need the archive.
	let templatesImported = 0;
	if (data.resume_templates?.length) {
		const result = await importResumeTemplates(
			profileId,
			data.resume_templates,
			templateAssets ?? new Map(),
			mediaMaps.renditions
		);
		templatesImported = result.imported;
		await restoreItemTemplates(mediaMaps, result.templateIds);

		// The wordings each document template uses by default. Both ends exist
		// only now: the wordings were made with the profile, the templates just
		// above, and each is named by where it sits in the payload.
		const defaults = (p.field_variants ?? []).flatMap((v, index) => {
			const variantId = translationIds.fieldVariantIdByIndex[index];
			if (variantId === undefined) return [];
			return (v?.default_in ?? []).flatMap((slug) => {
				const templateId = result.templateIds.get(templateKey('document', slug));
				return templateId === undefined
					? []
					: [{ variant_id: variantId, template_id: templateId, date_created: new Date() }];
			});
		});
		if (defaults.length > 0) {
			await dbDirect.insert(profile_field_variant_templates).values(defaults).onConflictDoNothing();
		}
	}

	return {
		profileId,
		profileName: finalName,
		mediaPathMapping,
		librarySlots,
		documentsImported,
		translationsImported,
		templatesImported,
		applicationsImported,
		jobsImported,
		createdIds: translationIds
	};
}

/**
 * Clear the child records an overwrite import is about to replace.
 *
 * Only ever delete what the payload can put back. `importFullAccountEntities`
 * runs for `scope: 'full'` alone, so anything it restores must be deleted under
 * the same condition — otherwise a profile-scope import silently empties tables
 * it never carried. That asymmetry is what cost the salary expectations below.
 */
async function deleteProfileChildren(profileId: number, scope: ExportData['scope']): Promise<void> {
	// Documents first — the ones hanging off a work experience would otherwise
	// survive their parent as unattached rows (ON DELETE SET NULL).
	await deleteProfileDocuments(profileId);

	// Sidecars keyed by entity id: stale rows would point at recreated entities.
	await deleteProfileTranslations(profileId);
	await deleteProfilePresentationTemplates(profileId);

	// Delete simple child records
	await dbDirect.delete(highlights).where(eq(highlights.profile_id, profileId));
	await dbDirect.delete(education).where(eq(education.profile_id, profileId));
	await dbDirect.delete(languages).where(eq(languages.profile_id, profileId));
	await dbDirect
		.delete(profile_field_variants)
		.where(eq(profile_field_variants.profile_id, profileId));
	await dbDirect.delete(references).where(eq(references.profile_id, profileId));
	await dbDirect.delete(certificates).where(eq(certificates.profile_id, profileId));
	// Stories and cheat sheets travel in the full-account payload only.
	if (scope === 'full') {
		await dbDirect.delete(project_stories).where(eq(project_stories.profile_id, profileId));
		await dbDirect.delete(cheat_sheets).where(eq(cheat_sheets.profile_id, profileId));
		await dbDirect.delete(posts).where(eq(posts.profile_id, profileId));
	}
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

	// Delete profile versions and extensions
	const vers = await dbDirect.query.profile_versions.findMany({
		where: eq(profile_versions.profile_id, profileId),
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
	await dbDirect.delete(profile_versions).where(eq(profile_versions.profile_id, profileId));

	// Delete applications and children — full-account payloads only, for the same
	// reason as the stories above. Deleting a profile's whole application history
	// on an import that cannot restore a single row of it is the worst version of
	// this mistake available in this function.
	if (scope === 'full') {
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
function buildProfileUpdateData(p: ExportedProfileData, name: string) {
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
async function generateUniqueSlug(name: string): Promise<string> {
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

/**
 * Import profile-related entities (resume/CV data)
 */
async function importProfileEntities(
	profileId: number,
	p: ExportedProfileData,
	mediaPathMapping: Map<string, string>
): Promise<{ projectIds: CreatedProjectIds; translationIds: CreatedTranslationIds }> {
	// Positions the document manifest refers to, filled in as projects are created
	const created = emptyCreatedProjectIds();
	// Positions the translation overlay refers to
	const translated = emptyCreatedTranslationIds(profileId);

	// Highlights
	for (const h of p.highlights ?? []) {
		await dbDirect.insert(highlights).values({
			profile_id: profileId,
			status: h.status || 'draft',
			sort: h.sort ?? null,
			text: h.text || null,
			// Undefined leaves the column's default, as before the export carried it.
			type: h.type || undefined,
			fa_icon: h.fa_icon || null,
			icon_name: h.icon_name || null
		});
	}

	// Education
	const educationList = p.education ?? [];
	for (let educationIndex = 0; educationIndex < educationList.length; educationIndex++) {
		const e = educationList[educationIndex];
		const [createdEdu] = await dbDirect
			.insert(education)
			.values({
				profile_id: profileId,
				status: e.status || 'draft',
				sort: e.sort ?? null,
				institution: e.institution || null,
				location: e.location || null,
				url: e.url || null,
				area: e.area || null,
				study_type: e.study_type || null,
				graduation_year: e.graduation_year ?? null,
				start_date: toDateString(e.start_date),
				end_date: toDateString(e.end_date),
				summary: e.summary || null,
				tags: toJsonValue(e.tags),
				level: typeof e.level === 'number' && e.level >= 1 && e.level <= 8 ? e.level : null
				// Its logo and banner slots are filled later, like the profile photo.
			})
			.returning();
		translated.educationIdByIndex[educationIndex] = createdEdu.id;

		// Track for media mapping
		if (e.logo_path) {
			mediaPathMapping.set(`education:${createdEdu.id}:logo_path`, e.logo_path);
		}
		if (e.banner_path) {
			mediaPathMapping.set(`education:${createdEdu.id}:banner_path`, e.banner_path);
		}
	}

	// Languages
	for (const [languageIndex, l] of (p.languages ?? []).entries()) {
		const [createdLang] = await dbDirect
			.insert(languages)
			.values({
				profile_id: profileId,
				status: l.status || 'draft',
				sort: l.sort ?? null,
				name: l.name || null,
				language_code: l.language_code || null,
				proficiency: l.proficiency || null
			})
			.returning({ id: languages.id });
		translated.languageIdByIndex[languageIndex] = createdLang.id;
	}

	// References. Indexed as they land, like every other entity the translation
	// overlay can name — the referee's position and quote are translatable, so a
	// round trip that lost the positions would print English on a translated
	// document.
	for (const [referenceIndex, r] of (p.references ?? []).entries()) {
		const [createdReference] = await dbDirect
			.insert(references)
			.values({
				profile_id: profileId,
				status: r.status || 'draft',
				sort: r.sort ?? null,
				author: r.author || '',
				author_position: r.author_position || null,
				author_email: r.author_email || null,
				author_phone: r.author_phone || null,
				text: r.text || null
			})
			.returning({ id: references.id });
		translated.referenceIdByIndex[referenceIndex] = createdReference.id;
	}

	// Certificates
	for (const cert of p.certificates ?? []) {
		const [createdCert] = await dbDirect
			.insert(certificates)
			.values({
				profile_id: profileId,
				status: cert.status || 'draft',
				sort: cert.sort ?? null,
				name: cert.name || '',
				issuer: cert.issuer || null,
				date: toDateString(cert.date),
				expiry_date: toDateString(cert.expiry_date),
				credential_id: cert.credential_id || null,
				url: cert.url || null,
				tags: toJsonValue(cert.tags),
				date_created: new Date()
			})
			.returning({ id: certificates.id });

		for (const skill of cert.skills ?? []) {
			await dbDirect.insert(certificate_skills).values({
				certificate_id: createdCert.id,
				sort: skill.sort ?? null,
				name: skill.name || null
			});
		}
	}

	// Tech skill categories + tech skills
	const techTypesList = await dbDirect.query.tech_skill_types.findMany({
		columns: { id: true, slug: true }
	});
	const techTypeBySlug = new Map(techTypesList.map((t) => [t.slug, t.id]));

	const categoryList = p.tech_skill_categories ?? [];
	for (let categoryIndex = 0; categoryIndex < categoryList.length; categoryIndex++) {
		const cat = categoryList[categoryIndex];
		const [createdCat] = await dbDirect
			.insert(tech_skill_categories)
			.values({
				profile_id: profileId,
				status: cat.status || 'draft',
				sort: cat.sort ?? null,
				name: cat.name || null,
				note: cat.note || null,
				fa_icon: cat.fa_icon || null,
				tags: toJsonValue(cat.tags)
			})
			.returning();

		translated.techSkillCategoryIdByIndex[categoryIndex] = createdCat.id;

		const skillList = cat.tech_skills ?? [];
		for (let skillIndex = 0; skillIndex < skillList.length; skillIndex++) {
			const skill = skillList[skillIndex];
			const [createdSkill] = await dbDirect
				.insert(tech_skills)
				.values({
					category_id: createdCat.id,
					status: skill.status || 'draft',
					sort: skill.sort ?? null,
					name: skill.name || null,
					years_experience: skill.years_experience
						? parseInt(String(skill.years_experience))
						: null,
					level: skill.level || null,
					tech_type_id: skill.tech_type ? (techTypeBySlug.get(skill.tech_type) ?? null) : null,
					tags: toJsonValue(skill.tags)
				})
				.returning({ id: tech_skills.id });
			translated.techSkillIdByIndex.set(`${categoryIndex}:${skillIndex}`, createdSkill.id);
		}
	}

	// Work experiences + children
	const workExperienceList = p.work_experiences ?? [];
	for (let workIndex = 0; workIndex < workExperienceList.length; workIndex++) {
		const w = workExperienceList[workIndex];
		const [createdWork] = await dbDirect
			.insert(work_experiences)
			.values({
				profile_id: profileId,
				name: w.name || '',
				location: w.location || '',
				work_mode: asWorkMode(w.work_mode),
				description: w.description || '',
				position: w.position || '',
				headline: w.headline || null,
				summary: w.summary || '',
				status: w.status || 'draft',
				sort: w.sort ?? null,
				start_date: toDateString(w.start_date),
				end_date: toDateString(w.end_date),
				website: w.website || null,
				tags: toJsonValue(w.tags),
				featured: w.featured === true,
				featured_sort: w.featured_sort ?? null,
				featured_summary: w.featured_summary || null,
				featured_result: w.featured_result || null
				// Its logo and banner slots are filled later, like the profile photo.
			})
			.returning();

		created.workExperienceIdByIndex[workIndex] = createdWork.id;
		translated.workExperienceIdByIndex[workIndex] = createdWork.id;
		await insertRelatedLinks(profileId, { work_experience_id: createdWork.id }, w.links);

		// Track for media mapping
		if (w.logo_path) {
			mediaPathMapping.set(`work_experience:${createdWork.id}:logo_path`, w.logo_path);
		}
		if (w.banner_path) {
			mediaPathMapping.set(`work_experience:${createdWork.id}:banner_path`, w.banner_path);
		}

		const achievementList = w.achievements ?? [];
		for (let achievementIndex = 0; achievementIndex < achievementList.length; achievementIndex++) {
			const a = achievementList[achievementIndex];
			const [createdAchievement] = await dbDirect
				.insert(work_experience_achievements)
				.values({
					work_experience_id: createdWork.id,
					status: a.status || 'draft',
					sort: a.sort ?? null,
					description: a.description || a.title || null,
					fa_icon: a.fa_icon || null,
					tags: toJsonValue(a.tags)
				})
				.returning({ id: work_experience_achievements.id });

			translated.workExperienceAchievementIdByIndex.set(
				`${workIndex}:${achievementIndex}`,
				createdAchievement.id
			);
		}

		const technologyList = w.technologies ?? [];
		for (let technologyIndex = 0; technologyIndex < technologyList.length; technologyIndex++) {
			const t = technologyList[technologyIndex];
			const [createdTechnology] = await dbDirect
				.insert(work_experience_technologies)
				.values({
					work_experience_id: createdWork.id,
					status: t.status || 'draft',
					sort: t.sort ?? null,
					name: t.name || null,
					tags: t.tags ?? null
				})
				.returning({ id: work_experience_technologies.id });
			translated.workExperienceTechnologyIdByIndex.set(
				`${workIndex}:${technologyIndex}`,
				createdTechnology.id
			);
		}

		const projectList = w.projects ?? [];
		for (let projectIndex = 0; projectIndex < projectList.length; projectIndex++) {
			const proj = projectList[projectIndex];
			const [createdProj] = await dbDirect
				.insert(work_experience_projects)
				.values({
					work_experience_id: createdWork.id,
					status: proj.status || 'draft',
					sort: proj.sort ?? null,
					name: proj.name || null,
					project_role: proj.project_role || null,
					url: proj.url || null,
					repo_url: proj.repo_url || null,
					start_date: toDateString(proj.start_date),
					end_date: toDateString(proj.end_date),
					summary: proj.summary || null,
					description: proj.description || null,
					outcome: proj.outcome || null,
					tags: proj.tags ?? null,
					featured: proj.featured === true,
					featured_sort: proj.featured_sort ?? null,
					featured_summary: proj.featured_summary || null,
					featured_result: proj.featured_result || null
				})
				.returning();

			created.workExperienceProjectIdByIndex.set(`${workIndex}:${projectIndex}`, createdProj.id);
			translated.workExperienceProjectIdByIndex.set(`${workIndex}:${projectIndex}`, createdProj.id);

			for (const pt of proj.technologies ?? []) {
				await dbDirect.insert(work_experience_project_technologies).values({
					work_experience_project_id: createdProj.id,
					sort: pt.sort ?? null,
					name: pt.name || null,
					tags: pt.tags ?? null
				});
			}
			await insertRelatedLinks(
				profileId,
				{ work_experience_project_id: createdProj.id },
				proj.links
			);
		}
	}

	// Side projects + children
	const sideProjectList = p.side_projects ?? [];
	for (let sideIndex = 0; sideIndex < sideProjectList.length; sideIndex++) {
		const sp = sideProjectList[sideIndex];
		const [createdSp] = await dbDirect
			.insert(side_projects)
			.values({
				profile_id: profileId,
				status: sp.status || 'draft',
				sort: sp.sort ?? null,
				name: sp.name || null,
				project_role: sp.project_role || null,
				start_date: toDateString(sp.start_date),
				end_date: toDateString(sp.end_date),
				url: sp.url || null,
				stars: sp.stars ?? null,
				summary: sp.summary || null,
				description: sp.description || null,
				outcome: sp.outcome || null,
				repo_url: sp.repo_url || null,
				tags: toJsonValue(sp.tags),
				featured: sp.featured === true,
				featured_sort: sp.featured_sort ?? null,
				featured_summary: sp.featured_summary || null,
				featured_result: sp.featured_result || null
				// Its image and banner slots are filled later, like the profile photo.
			})
			.returning();

		created.sideProjectIdByIndex[sideIndex] = createdSp.id;
		translated.sideProjectIdByIndex[sideIndex] = createdSp.id;

		// Track for media mapping
		if (sp.image_path) {
			mediaPathMapping.set(`side_project:${createdSp.id}:image_path`, sp.image_path);
		}
		if (sp.banner_path) {
			mediaPathMapping.set(`side_project:${createdSp.id}:banner_path`, sp.banner_path);
		}

		const sideAchievements = sp.achievements ?? [];
		for (let achievementIndex = 0; achievementIndex < sideAchievements.length; achievementIndex++) {
			const a = sideAchievements[achievementIndex];
			const [createdAchievement] = await dbDirect
				.insert(side_project_achievements)
				.values({
					side_project_id: createdSp.id,
					description: a.description || null,
					sort: a.sort ?? null
				})
				.returning({ id: side_project_achievements.id });

			translated.sideProjectAchievementIdByIndex.set(
				`${sideIndex}:${achievementIndex}`,
				createdAchievement.id
			);
		}

		for (const t of sp.technologies ?? []) {
			await dbDirect.insert(side_project_technologies).values({
				side_project_id: createdSp.id,
				sort: t.sort ?? null,
				name: t.name || null,
				tags: t.tags ?? null
			});
		}
		await insertRelatedLinks(profileId, { side_project_id: createdSp.id }, sp.links);
	}

	// Alternative wordings. Their positions feed the translation overlay, so
	// they are inserted in export order and indexed as they land — a variant
	// whose translation cannot find it would print English on a Dutch document.
	//
	// After every row a wording can be on, because each names its row by its
	// position in the payload, and that row has to exist to be named. One that
	// names a row this payload does not hold is skipped rather than landing on
	// the profile, where it would print nowhere. An archive written before any
	// row could have wordings says `work_experience_index` for a role's, and
	// nothing for the profile's.
	for (const [variantIndex, v] of (p.field_variants ?? []).entries()) {
		if (!v?.field || !v?.value) continue;
		const target =
			v.target ??
			(typeof v.work_experience_index === 'number'
				? { kind: 'work_experience' as const, work_experience_index: v.work_experience_index }
				: { kind: 'profile' as const });
		if (target.kind === 'field_variant') continue;
		const row = resolveTranslationEntity(target, translated);
		if (!row) continue;
		const [createdVariant] = await dbDirect
			.insert(profile_field_variants)
			.values({
				profile_id: profileId,
				entity_type: row.entity_type,
				entity_id: row.entity_id,
				field: v.field,
				label: v.label || 'Alternative',
				value: v.value,
				note: v.note || null,
				sort: v.sort ?? variantIndex,
				date_created: new Date(),
				date_updated: new Date()
			})
			.returning({ id: profile_field_variants.id });
		translated.fieldVariantIdByIndex[variantIndex] = createdVariant.id;
	}

	// Profile versions + extensions
	const versionSlugToId = new Map<string, number>();

	for (const pv of p.profile_versions ?? []) {
		// Backward compat: old exports have name=slug, description=display name
		const slug = pv.slug || pv.name || null;
		const name = pv.slug ? pv.name || null : pv.description || null;
		const [createdPv] = await dbDirect
			.insert(profile_versions)
			.values({
				profile_id: profileId,
				status: pv.status || 'draft',
				sort: pv.sort ?? null,
				slug: slug,
				name: name,
				toggles: toJsonValue(pv.toggles)
			})
			.returning();
		if (slug) {
			versionSlugToId.set(slug, createdPv.id);
		}
	}

	// Create extensions (resolve extends_from slug -> id)
	for (const pv of p.profile_versions ?? []) {
		const slug = pv.slug || pv.name;
		if (pv.extends_from && slug) {
			const extenderId = versionSlugToId.get(slug);
			const extendedId = versionSlugToId.get(pv.extends_from);
			if (extenderId && extendedId) {
				await dbDirect.insert(profile_version_extensions).values({
					extender_id: extenderId,
					extended_id: extendedId
				});
			}
		}
	}

	// Generate PDFs for all imported versions (fire-and-forget)
	for (const pv of p.profile_versions ?? []) {
		const slug = pv.slug || pv.name;
		if (slug) {
			generateVersionPdfs(profileId, slug).catch(console.error);
		}
	}

	// Track profile photo path for media import
	if (p.profile_photo_path) {
		mediaPathMapping.set(`profile:${profileId}:profile_photo_path`, p.profile_photo_path);
	}

	return { projectIds: created, translationIds: translated };
}

/**
 * Import full account entities (beyond profile data)
 */
/**
 * Each slot on the restored rows with the rendition it showed in the source,
 * by source id, for `restoreSlotRenditions` to map.
 */
function slotSources(
	p: ExportedProfileData,
	profileId: number,
	ids: {
		workExperienceIdByIndex: number[];
		workExperienceProjectIdByIndex: Map<string, number>;
		educationIdByIndex: number[];
		sideProjectIdByIndex: number[];
	}
): { table: string; column: string; id: number; source: string | null | undefined }[] {
	const slots: { table: string; column: string; id: number; source: string | null | undefined }[] =
		[{ table: 'profiles', column: 'profile_photo_id', id: profileId, source: p.profile_photo_id }];
	(p.work_experiences ?? []).forEach((w, i) => {
		const id = ids.workExperienceIdByIndex[i];
		if (!id) return;
		slots.push({ table: 'work_experiences', column: 'logo_id', id, source: w.logo_id });
		slots.push({ table: 'work_experiences', column: 'banner_id', id, source: w.banner_id });
		(w.projects ?? []).forEach((proj, j) => {
			const projectId = ids.workExperienceProjectIdByIndex.get(`${i}:${j}`);
			if (!projectId) return;
			slots.push({
				table: 'work_experience_projects',
				column: 'logo_id',
				id: projectId,
				source: proj.logo_id
			});
		});
	});
	(p.education ?? []).forEach((e, i) => {
		const id = ids.educationIdByIndex[i];
		if (!id) return;
		slots.push({ table: 'education', column: 'logo_id', id, source: e.logo_id });
		slots.push({ table: 'education', column: 'banner_id', id, source: e.banner_id });
	});
	(p.side_projects ?? []).forEach((sp, i) => {
		const id = ids.sideProjectIdByIndex[i];
		if (!id) return;
		slots.push({ table: 'side_projects', column: 'logo_id', id, source: sp.logo_id });
	});
	return slots;
}

/**
 * A project's screenshots as the archive lists them. An archive from before
 * the gallery has an image and a banner instead, which become its first two,
 * as migration 0138 moved them.
 */
function screenshotSources(project: {
	images?: string[];
	image_id?: string;
	banner_id?: string;
}): (string | undefined)[] {
	return project.images ?? [project.image_id, project.banner_id];
}

/** Each restored project's screenshots, for `restoreProjectGalleries`. */
function gallerySources(
	p: ExportedProfileData,
	ids: {
		workExperienceIdByIndex: number[];
		workExperienceProjectIdByIndex: Map<string, number>;
		sideProjectIdByIndex: number[];
	}
): GallerySource[] {
	const galleries: GallerySource[] = [];
	(p.work_experiences ?? []).forEach((w, i) => {
		(w.projects ?? []).forEach((proj, j) => {
			const id = ids.workExperienceProjectIdByIndex.get(`${i}:${j}`);
			if (id) {
				galleries.push({
					entityType: 'work_experience_project',
					id,
					sources: screenshotSources(proj)
				});
			}
		});
	});
	(p.side_projects ?? []).forEach((sp, i) => {
		const id = ids.sideProjectIdByIndex[i];
		if (id) galleries.push({ entityType: 'side_project', id, sources: screenshotSources(sp) });
	});
	return galleries;
}

async function importFullAccountEntities(
	profileId: number,
	userId: string,
	data: FullExportData,
	mediaMaps: MediaLibraryIdMaps,
	work: AccountWorkContext
): Promise<{ applicationsImported: number; jobsImported: number }> {
	// Project stories, each with the project it is about and its earlier versions.
	for (const ps of listOf(data.project_stories) as ExportedProjectStory[]) {
		const about = entityAtPosition(ps?.about, work.created);
		const [story] = await dbDirect
			.insert(project_stories)
			.values({
				...restored(project_stories, STORY_COLUMNS, ps),
				profile_id: profileId,
				work_experience_project_id:
					about?.entity_type === 'work_experience_project' ? about.entity_id : null,
				side_project_id: about?.entity_type === 'side_project' ? about.entity_id : null,
				work_experience_id: about?.entity_type === 'work_experience' ? about.entity_id : null
			} as typeof project_stories.$inferInsert)
			.returning({ id: project_stories.id });
		await importTextHistory('story', story.id, ps?.history);
	}

	// Cheat sheets
	for (const cs of listOf(data.cheat_sheets) as ExportedCheatSheet[]) {
		const [sheet] = await dbDirect
			.insert(cheat_sheets)
			.values({
				...restored(cheat_sheets, CHEAT_SHEET_COLUMNS, cs),
				profile_id: profileId
			} as typeof cheat_sheets.$inferInsert)
			.returning({ id: cheat_sheets.id });
		await importTextHistory('cheat_sheet', sheet.id, cs?.history);
	}

	// Blog posts, every one as a draft: an imported profile publishes nothing
	// until its owner says so. The first publication date is kept, so
	// publishing one again dates it as before. Addresses are made free on this
	// profile, since the archive may come from a profile that still has them.
	for (const p of data.posts ?? []) {
		if (!p.title?.trim()) continue;
		// The body's pictures: the ones the library brought back, by new id.
		const images = (p.images ?? []).flatMap((source) => {
			const id = mediaMaps.renditions.get(source);
			return id ? [{ source, id }] : [];
		});
		const [inserted] = await dbDirect
			.insert(posts)
			.values({
				profile_id: profileId,
				title: p.title.trim().slice(0, 255),
				slug: await freeSlug(profileId, p.slug || p.title),
				summary: p.summary || null,
				content: relinkPostImages(p.content || null, images),
				status: p.published_at ? 'unpublished' : 'draft',
				published_at: p.published_at ? new Date(p.published_at) : null,
				date_created: p.date_created ? new Date(p.date_created) : new Date(),
				cover_id: p.cover ? (mediaMaps.renditions.get(p.cover) ?? null) : null,
				canonical_url: p.canonical_url || null,
				indexable: !!p.indexable,
				featured: !!p.featured,
				language: p.language || null
			})
			.returning({ id: posts.id });
		if (images.length) {
			await dbDirect
				.insert(post_images)
				.values(images.map((i) => ({ post_id: inserted.id, rendition_id: i.id })))
				.onConflictDoNothing();
		}
		await importTextHistory('post', inserted.id, p.history);
	}

	// Salary asks, in either shape: an export from before the salary split
	// carries an hourly base rate, converted here the way the migration did,
	// keeping the assumptions this profile already has (it never carried them).
	if (data.salary_settings) {
		const current = await dbDirect.query.profiles.findFirst({
			where: eq(profiles.id, profileId),
			columns: { salary_employed: true, salary_freelance: true }
		});
		const salary = salaryFromExport(data.salary_settings, {
			employed: storedEmployed(current?.salary_employed),
			freelance: storedFreelance(current?.salary_freelance)
		});
		await dbDirect
			.update(profiles)
			.set({
				salary_employed: salary.employed,
				salary_freelance: salary.freelance,
				salary_adjustments: salary.adjustments
			})
			.where(eq(profiles.id, profileId));
	}

	// Applications. Each points at a job: the one the payload carries whole
	// (import-jobs.ts), or for a payload from before that, one found by its
	// address or made from a title, a company and the address. Either is
	// marked created_manually when made, so it is not mistaken for a live scrape.
	const jobContext = newJobImportContext(profileId, userId);
	let applicationsImported = 0;

	// The payload lists them newest first. Oldest first here, so their ids
	// follow their age as they did where they came from.
	for (const app of (listOf(data.applications) as ExportedApplication[]).reverse()) {
		if (!app || typeof app !== 'object') continue;
		let jobId: number | null = null;
		// A payload is an uploaded file: only text is taken for these three.
		const text = (value: unknown) => (typeof value === 'string' && value ? value : null);
		const sourceUrl = text(app.source_url);
		const jobTitle = text(app.job_title);
		const company = text(app.company);

		if (app.job && typeof app.job === 'object') {
			jobId = await importJob(app.job, jobContext);
		} else if (sourceUrl) {
			// Only a posting this account may already see: one that one of its
			// own profiles holds. An application makes its
			// profile a holder, so reusing any row with this URL would let an
			// uploaded file open a job that is someone else's alone
			// (jobs/job-access.ts). Never a hand-entered job either way.
			jobId = await seeableJobByUrl(sourceUrl, userId);
		}

		if (jobId === null && (jobTitle || company || sourceUrl)) {
			const [createdJob] = await dbDirect
				.insert(jobs)
				.values({
					title: jobTitle,
					company,
					source_url: sourceUrl,
					created_manually: true,
					date_created: new Date()
				})
				.returning({ id: jobs.id });
			jobId = createdJob.id;
		}

		// The application and everything filed under it: letters and answers
		// with their histories, the stage history, the timeline with its files,
		// and the versions made for the job (import-account-work.ts).
		const createdApp = { id: await importApplication(app, jobId, work) };

		// Which picture went up on this platform, where the library came along.
		for (const record of app.media ?? []) {
			const renditionId = mediaMaps.renditions.get(record.rendition);
			const uploaded = toDateString(record.date_uploaded);
			if (!renditionId || !uploaded) continue;
			await dbDirect.insert(application_media).values({
				application_id: createdApp.id,
				rendition_id: renditionId,
				date_uploaded: uploaded,
				date_created: new Date()
			});
		}

		// Only an export written before notes moved to the timeline has these.
		for (const note of legacyNoteEntries(app.application_note)) {
			await dbDirect.insert(application_records).values({
				application_id: createdApp.id,
				record_type: 'note',
				...note,
				extraction_status: 'none'
			});
		}

		applicationsImported++;
	}

	// The jobs not applied to that the person chose to take along.
	let jobsImported = 0;
	for (const job of listOf(data.jobs)) {
		if ((await importJob(job, jobContext)) !== null) jobsImported++;
	}

	return { applicationsImported, jobsImported };
}

/**
 * Check if export data is valid
 */
export function validateExportData(data: unknown): data is ExportData {
	if (!data || typeof data !== 'object') return false;

	const d = data as Record<string, unknown>;

	// Check required fields
	if (d.version !== '2.0') return false;
	if (!['profile', 'full'].includes(d.scope as string)) return false;
	if (typeof d.exported_at !== 'string') return false;
	if (!d.profile || typeof d.profile !== 'object') return false;

	return true;
}

/**
 * Check if data is legacy v1.0 format
 */
export function isLegacyFormat(data: unknown): boolean {
	if (!data || typeof data !== 'object') return false;

	const d = data as Record<string, unknown>;

	// Legacy format has "profile" at root without version field
	return (
		d.profile !== undefined &&
		d.version === undefined &&
		typeof (d.profile as Record<string, unknown>).name === 'string'
	);
}

/**
 * A role's or project's related links, under the row just created for it.
 * Each goes through the check the editing route uses, so an archive cannot
 * bring in what the form would refuse (an address that is not http(s), a
 * note past its length); one that fails it is skipped.
 */
async function insertRelatedLinks(
	profileId: number,
	subject:
		| { work_experience_id: number }
		| { work_experience_project_id: number }
		| { side_project_id: number },
	links: ExportedRelatedLink[] | undefined
): Promise<void> {
	for (const [index, link] of (links ?? []).entries()) {
		const parsed = parseLinkInput({ url: link?.url, note: link?.note });
		if (!parsed.ok) continue;
		await dbDirect.insert(related_links).values({
			profile_id: profileId,
			...subject,
			url: parsed.url,
			note: parsed.note,
			sort: link.sort ?? index
		});
	}
}
