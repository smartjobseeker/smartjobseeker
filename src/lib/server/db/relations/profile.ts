/**
 * Relations of the profile and the sections right under it.
 */
import { relations } from 'drizzle-orm/relations';
import {
	ai_chats,
	api_keys,
	applications,
	certificate_skills,
	certificates,
	cheat_sheets,
	posts,
	project_images,
	collected_data,
	config,
	education,
	files,
	highlights,
	job_importers,
	job_match_history,
	job_matches,
	job_statuses,
	languages,
	match_config,
	media_items,
	media_presets,
	media_renditions,
	platform_profiles,
	profile_document_projects,
	profile_exports,
	profile_field_variants,
	profile_versions,
	profiles,
	project_stories,
	related_links,
	references,
	search_tasks,
	side_projects,
	tech_skill_categories,
	tech_skill_types,
	tech_skills,
	verification_email_addresses,
	work_experience_projects,
	work_experiences
} from '../schema';

export const collected_dataRelations = relations(collected_data, ({ one }) => ({
	profile: one(profiles, {
		fields: [collected_data.profile_id],
		references: [profiles.id]
	})
}));

export const profilesRelations = relations(profiles, ({ one, many }) => ({
	collected_data: many(collected_data),
	configs: many(config),
	educations: many(education),
	highlights: many(highlights),
	match_configs: many(match_config),
	job_matches: many(job_matches),
	platform_profiles: many(platform_profiles),
	languages: many(languages),
	project_stories: many(project_stories),
	profile_exports: many(profile_exports),
	references: many(references),
	profile_versions: many(profile_versions, {
		relationName: 'profile_versions_profile_id_profiles_id'
	}),
	side_projects: many(side_projects),
	tech_skill_categories: many(tech_skill_categories),
	cheat_sheets: many(cheat_sheets),
	profile_document_projects: many(profile_document_projects),
	work_experiences: many(work_experiences),
	applications: many(applications),
	api_keys: many(api_keys),
	search_tasks: many(search_tasks),
	ai_chats: many(ai_chats),
	job_statuses: many(job_statuses),
	source_cv_file: one(files, {
		fields: [profiles.source_cv],
		references: [files.id]
	}),
	profile_version_public_cv_version_id: one(profile_versions, {
		fields: [profiles.public_cv_version_id],
		references: [profile_versions.id],
		relationName: 'profiles_public_cv_version_id_profile_versions_id'
	}),
	profile_version_public_resume_version_id: one(profile_versions, {
		fields: [profiles.public_resume_version_id],
		references: [profile_versions.id],
		relationName: 'profiles_public_resume_version_id_profile_versions_id'
	}),
	profile_version_base_cv_version_id: one(profile_versions, {
		fields: [profiles.base_cv_version_id],
		references: [profile_versions.id],
		relationName: 'profiles_base_cv_version_id_profile_versions_id'
	}),
	profile_version_base_resume_version_id: one(profile_versions, {
		fields: [profiles.base_resume_version_id],
		references: [profile_versions.id],
		relationName: 'profiles_base_resume_version_id_profile_versions_id'
	}),
	job_match_histories: many(job_match_history),
	job_importers: many(job_importers),
	verification_email_addresses: many(verification_email_addresses),
	certificates: many(certificates),
	field_variants: many(profile_field_variants),
	media_items: many(media_items),
	media_presets: many(media_presets),
	posts: many(posts)
}));

export const educationRelations = relations(education, ({ one }) => ({
	profile: one(profiles, {
		fields: [education.profile_id],
		references: [profiles.id]
	})
}));

export const highlightsRelations = relations(highlights, ({ one }) => ({
	profile: one(profiles, {
		fields: [highlights.profile_id],
		references: [profiles.id]
	})
}));

export const languagesRelations = relations(languages, ({ one }) => ({
	profile: one(profiles, {
		fields: [languages.profile_id],
		references: [profiles.id]
	})
}));

export const profile_exportsRelations = relations(profile_exports, ({ one }) => ({
	file: one(files, {
		fields: [profile_exports.file_id],
		references: [files.id]
	}),
	profile: one(profiles, {
		fields: [profile_exports.profile_id],
		references: [profiles.id]
	})
}));

export const referencesRelations = relations(references, ({ one }) => ({
	profile: one(profiles, {
		fields: [references.profile_id],
		references: [profiles.id]
	})
}));

export const tech_skill_categoriesRelations = relations(tech_skill_categories, ({ one, many }) => ({
	profile: one(profiles, {
		fields: [tech_skill_categories.profile_id],
		references: [profiles.id]
	}),
	tech_skills: many(tech_skills)
}));

export const tech_skillsRelations = relations(tech_skills, ({ one }) => ({
	tech_skill_category: one(tech_skill_categories, {
		fields: [tech_skills.category_id],
		references: [tech_skill_categories.id]
	}),
	tech_skill_type: one(tech_skill_types, {
		fields: [tech_skills.tech_type_id],
		references: [tech_skill_types.id]
	})
}));

export const tech_skill_typesRelations = relations(tech_skill_types, ({ many }) => ({
	tech_skills: many(tech_skills)
}));

export const related_linksRelations = relations(related_links, ({ one }) => ({
	profile: one(profiles, {
		fields: [related_links.profile_id],
		references: [profiles.id]
	}),
	work_experience: one(work_experiences, {
		fields: [related_links.work_experience_id],
		references: [work_experiences.id]
	}),
	work_experience_project: one(work_experience_projects, {
		fields: [related_links.work_experience_project_id],
		references: [work_experience_projects.id]
	}),
	side_project: one(side_projects, {
		fields: [related_links.side_project_id],
		references: [side_projects.id]
	})
}));

export const project_imagesRelations = relations(project_images, ({ one }) => ({
	side_project: one(side_projects, {
		fields: [project_images.side_project_id],
		references: [side_projects.id]
	}),
	work_experience_project: one(work_experience_projects, {
		fields: [project_images.work_experience_project_id],
		references: [work_experience_projects.id]
	}),
	rendition: one(media_renditions, {
		fields: [project_images.rendition_id],
		references: [media_renditions.id]
	})
}));

export const certificatesRelations = relations(certificates, ({ one, many }) => ({
	profile: one(profiles, {
		fields: [certificates.profile_id],
		references: [profiles.id]
	}),
	file: one(files, {
		fields: [certificates.file_id],
		references: [files.id]
	}),
	certificate_skills: many(certificate_skills)
}));

export const certificate_skillsRelations = relations(certificate_skills, ({ one }) => ({
	certificate: one(certificates, {
		fields: [certificate_skills.certificate_id],
		references: [certificates.id]
	})
}));
