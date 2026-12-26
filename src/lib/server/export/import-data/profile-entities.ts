/**
 * Everything that hangs off a profile, in the order the references need.
 */
import { dbDirect } from '#lib/server/db/index.ts';
import { afterCommit } from '#lib/server/db/ambient-transaction.ts';
import {
	highlights,
	education,
	languages,
	profile_field_variants,
	references,
	certificate_skills,
	certificates,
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
	profile_version_extensions
} from '#lib/server/db/schema.ts';
import { generateVersionPdfs } from '#lib/server/profile/generate-version-pdfs.ts';
import { toDateString } from '#lib/tools/date-utils.ts';
import { asWorkMode } from '#lib/work-mode.ts';
import { emptyCreatedProjectIds, type CreatedProjectIds } from '../import-documents';
import {
	emptyCreatedTranslationIds,
	resolveTranslationEntity,
	type CreatedTranslationIds
} from '../import-translations';
import type { GallerySource } from '../import-media-library';
import { parseLinkInput } from '#lib/server/profile/related-links.ts';
import type { ExportedProfileData, ExportedRelatedLink } from '../types';

// Helper to convert JSON value for database insert
function toJsonValue(value: unknown): unknown | undefined {
	if (value === null || value === undefined) return undefined;
	return value as unknown;
}

/**
 * Import profile-related entities (resume/CV data)
 */
export async function importProfileEntities(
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

	// Generate PDFs for all imported versions (fire-and-forget), once they are
	// there for the page that prints them to read.
	for (const pv of p.profile_versions ?? []) {
		const slug = pv.slug || pv.name;
		if (slug) {
			await afterCommit(() => void generateVersionPdfs(profileId, slug).catch(console.error));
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
export function slotSources(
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
export function gallerySources(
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
