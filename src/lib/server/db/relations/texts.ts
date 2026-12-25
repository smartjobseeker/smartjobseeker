/**
 * Relations of posts, cheat sheets and the assistant.
 */
import { relations } from 'drizzle-orm/relations';
import {
	ai_chats,
	ai_prompts,
	application_letters,
	application_questions,
	cheat_sheets,
	posts,
	post_versions,
	post_reports,
	post_images,
	job_matches,
	jobs,
	letter_versions,
	media_renditions,
	profiles,
	project_stories,
	side_projects,
	work_experience_projects,
	work_experiences
} from '../schema';

export const ai_promptsRelations = relations(ai_prompts, () => ({}));

export const ai_chatsRelations = relations(ai_chats, ({ one, many }) => ({
	job_matches: many(job_matches),
	jobs: many(jobs),
	ai_chat: one(ai_chats, {
		fields: [ai_chats.followup_to],
		references: [ai_chats.id],
		relationName: 'ai_chats_followup_to_ai_chats_id'
	}),
	ai_chats: many(ai_chats, {
		relationName: 'ai_chats_followup_to_ai_chats_id'
	}),
	profile: one(profiles, {
		fields: [ai_chats.profile_id],
		references: [profiles.id]
	}),
	application_letters: many(application_letters),
	application_questions: many(application_questions),
	letter_versions: many(letter_versions)
}));

export const postsRelations = relations(posts, ({ one, many }) => ({
	profile: one(profiles, {
		fields: [posts.profile_id],
		references: [profiles.id]
	}),
	cover: one(media_renditions, {
		fields: [posts.cover_id],
		references: [media_renditions.id]
	}),
	work_experience: one(work_experiences, {
		fields: [posts.work_experience_id],
		references: [work_experiences.id]
	}),
	work_experience_project: one(work_experience_projects, {
		fields: [posts.work_experience_project_id],
		references: [work_experience_projects.id]
	}),
	side_project: one(side_projects, {
		fields: [posts.side_project_id],
		references: [side_projects.id]
	}),
	story: one(project_stories, {
		fields: [posts.story_id],
		references: [project_stories.id]
	}),
	versions: many(post_versions),
	reports: many(post_reports),
	images: many(post_images)
}));

export const post_versionsRelations = relations(post_versions, ({ one }) => ({
	post: one(posts, {
		fields: [post_versions.post],
		references: [posts.id]
	})
}));

export const post_imagesRelations = relations(post_images, ({ one }) => ({
	post: one(posts, {
		fields: [post_images.post_id],
		references: [posts.id]
	}),
	rendition: one(media_renditions, {
		fields: [post_images.rendition_id],
		references: [media_renditions.id]
	})
}));

export const post_reportsRelations = relations(post_reports, ({ one }) => ({
	post: one(posts, {
		fields: [post_reports.post_id],
		references: [posts.id]
	})
}));

export const cheat_sheetsRelations = relations(cheat_sheets, ({ one }) => ({
	profile: one(profiles, {
		fields: [cheat_sheets.profile_id],
		references: [profiles.id]
	})
}));
