/**
 * Relations of files, media and presentation templates.
 */
import { relations } from 'drizzle-orm/relations';
import {
	application_media,
	application_records,
	applications,
	certificates,
	files,
	job_resources,
	media_items,
	media_presets,
	media_renditions,
	presentation_template_assets,
	presentation_templates,
	profile_document_files,
	profile_document_projects,
	profile_exports,
	profiles,
	side_projects,
	user_feedback_files,
	work_experience_projects,
	work_experiences
} from '../schema';

export const filesRelations = relations(files, ({ many }) => ({
	application_records: many(application_records),
	job_resources: many(job_resources),
	profile_exports: many(profile_exports),
	applications: many(applications),
	// profiles.source_cv: the CV a profile was parsed from. It carries no foreign
	// key -- see SOFT_REFERENCE_GUARDS in uploads/reap.ts -- but the relation is
	// what lets the admin file browser name the profile a source CV belongs to.
	profiles: many(profiles),
	user_feedback_files: many(user_feedback_files),
	profile_document_projects: many(profile_document_projects),
	presentation_template_assets: many(presentation_template_assets),
	certificates: many(certificates),
	media_items: many(media_items),
	media_renditions: many(media_renditions)
}));

export const presentation_template_assetsRelations = relations(
	presentation_template_assets,
	({ one }) => ({
		template: one(presentation_templates, {
			fields: [presentation_template_assets.template_id],
			references: [presentation_templates.id]
		}),
		file: one(files, {
			fields: [presentation_template_assets.file_id],
			references: [files.id]
		}),
		rendition: one(media_renditions, {
			fields: [presentation_template_assets.rendition_id],
			references: [media_renditions.id]
		})
	})
);

export const media_itemsRelations = relations(media_items, ({ one, many }) => ({
	profile: one(profiles, {
		fields: [media_items.profile_id],
		references: [profiles.id]
	}),
	file: one(files, {
		fields: [media_items.file_id],
		references: [files.id]
	}),
	replaces: one(media_items, {
		fields: [media_items.replaces_id],
		references: [media_items.id],
		relationName: 'media_items_replaces'
	}),
	replaced_by: many(media_items, { relationName: 'media_items_replaces' }),
	template: one(presentation_templates, {
		fields: [media_items.template_id],
		references: [presentation_templates.id]
	}),
	renditions: many(media_renditions)
}));

export const media_presetsRelations = relations(media_presets, ({ one, many }) => ({
	profile: one(profiles, {
		fields: [media_presets.profile_id],
		references: [profiles.id]
	}),
	renditions: many(media_renditions)
}));

export const media_renditionsRelations = relations(media_renditions, ({ one, many }) => ({
	item: one(media_items, {
		fields: [media_renditions.item_id],
		references: [media_items.id]
	}),
	preset: one(media_presets, {
		fields: [media_renditions.preset_id],
		references: [media_presets.id]
	}),
	file: one(files, {
		fields: [media_renditions.file_id],
		references: [files.id]
	}),
	application_media: many(application_media)
}));

export const presentation_templatesRelations = relations(
	presentation_templates,
	({ one, many }) => ({
		profile: one(profiles, {
			fields: [presentation_templates.profile_id],
			references: [profiles.id]
		}),
		presentation_template_assets: many(presentation_template_assets)
	})
);

export const profile_document_projectsRelations = relations(
	profile_document_projects,
	({ one, many }) => ({
		profile: one(profiles, {
			fields: [profile_document_projects.profile_id],
			references: [profiles.id]
		}),
		work_experience: one(work_experiences, {
			fields: [profile_document_projects.work_experience_id],
			references: [work_experiences.id]
		}),
		work_experience_project: one(work_experience_projects, {
			fields: [profile_document_projects.work_experience_project_id],
			references: [work_experience_projects.id]
		}),
		side_project: one(side_projects, {
			fields: [profile_document_projects.side_project_id],
			references: [side_projects.id]
		}),
		file: one(files, {
			fields: [profile_document_projects.file_id],
			references: [files.id]
		}),
		profile_document_files: many(profile_document_files)
	})
);

export const profile_document_filesRelations = relations(profile_document_files, ({ one }) => ({
	project: one(profile_document_projects, {
		fields: [profile_document_files.project_id],
		references: [profile_document_projects.id]
	})
}));
