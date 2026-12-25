/**
 * Relations of resume versions and of the wordings a field has.
 */
import { relations } from 'drizzle-orm/relations';
import {
	applications,
	profile_version_extensions,
	profile_field_variants,
	profile_version_overrides,
	profile_version_skill_words,
	profile_versions,
	profiles,
	tech_skill_categories
} from '../schema';

export const profile_versionsRelations = relations(profile_versions, ({ one, many }) => ({
	profile: one(profiles, {
		fields: [profile_versions.profile_id],
		references: [profiles.id],
		relationName: 'profile_versions_profile_id_profiles_id'
	}),
	profile_version_extensions_extended_id: many(profile_version_extensions, {
		relationName: 'profile_version_extensions_extended_id_profile_versions_id'
	}),
	extension_links: many(profile_version_extensions, {
		relationName: 'profile_version_extensions_extender_id_profile_versions_id'
	}),
	profiles_public_cv_version_id: many(profiles, {
		relationName: 'profiles_public_cv_version_id_profile_versions_id'
	}),
	profiles_public_resume_version_id: many(profiles, {
		relationName: 'profiles_public_resume_version_id_profile_versions_id'
	}),
	profiles_base_cv_version_id: many(profiles, {
		relationName: 'profiles_base_cv_version_id_profile_versions_id'
	}),
	profiles_base_resume_version_id: many(profiles, {
		relationName: 'profiles_base_resume_version_id_profile_versions_id'
	}),
	application: one(applications, {
		fields: [profile_versions.application_id],
		references: [applications.id]
	}),
	overrides: many(profile_version_overrides),
	// Words this version prints that no profile skill holds — see
	// profile_version_skill_words in schema.ts.
	skill_words: many(profile_version_skill_words)
}));

export const profile_version_overridesRelations = relations(
	profile_version_overrides,
	({ one }) => ({
		version: one(profile_versions, {
			fields: [profile_version_overrides.version_id],
			references: [profile_versions.id]
		})
	})
);

export const profile_version_skill_wordsRelations = relations(
	profile_version_skill_words,
	({ one }) => ({
		version: one(profile_versions, {
			fields: [profile_version_skill_words.version_id],
			references: [profile_versions.id]
		}),
		category: one(tech_skill_categories, {
			fields: [profile_version_skill_words.category_id],
			references: [tech_skill_categories.id]
		})
	})
);

export const profile_field_variantsRelations = relations(profile_field_variants, ({ one }) => ({
	profile: one(profiles, {
		fields: [profile_field_variants.profile_id],
		references: [profiles.id]
	})
}));

export const profile_version_extensionsRelations = relations(
	profile_version_extensions,
	({ one }) => ({
		extended: one(profile_versions, {
			fields: [profile_version_extensions.extended_id],
			references: [profile_versions.id],
			relationName: 'profile_version_extensions_extended_id_profile_versions_id'
		}),
		profile_version_extender_id: one(profile_versions, {
			fields: [profile_version_extensions.extender_id],
			references: [profile_versions.id],
			relationName: 'profile_version_extensions_extender_id_profile_versions_id'
		})
	})
);
