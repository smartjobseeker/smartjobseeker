/**
 * Relations of work experience, side projects and stories.
 */
import { relations } from 'drizzle-orm/relations';
import {
	project_images,
	profile_document_projects,
	profiles,
	project_stories,
	related_links,
	side_project_achievements,
	side_project_technologies,
	side_projects,
	work_experience_achievements,
	work_experience_project_technologies,
	work_experience_projects,
	work_experience_technologies,
	work_experiences
} from '../schema';

export const project_storiesRelations = relations(project_stories, ({ one }) => ({
	profile: one(profiles, {
		fields: [project_stories.profile_id],
		references: [profiles.id]
	}),
	work_experience_project: one(work_experience_projects, {
		fields: [project_stories.work_experience_project_id],
		references: [work_experience_projects.id]
	}),
	side_project: one(side_projects, {
		fields: [project_stories.side_project_id],
		references: [side_projects.id]
	}),
	work_experience: one(work_experiences, {
		fields: [project_stories.work_experience_id],
		references: [work_experiences.id]
	})
}));

export const side_project_technologiesRelations = relations(
	side_project_technologies,
	({ one }) => ({
		side_project: one(side_projects, {
			fields: [side_project_technologies.side_project_id],
			references: [side_projects.id]
		})
	})
);

export const side_projectsRelations = relations(side_projects, ({ one, many }) => ({
	side_project_technologies: many(side_project_technologies),
	profile: one(profiles, {
		fields: [side_projects.profile_id],
		references: [profiles.id]
	}),
	side_project_achievements: many(side_project_achievements),
	profile_document_projects: many(profile_document_projects),
	project_stories: many(project_stories),
	project_images: many(project_images),
	related_links: many(related_links)
}));

export const work_experience_achievementsRelations = relations(
	work_experience_achievements,
	({ one }) => ({
		work_experience: one(work_experiences, {
			fields: [work_experience_achievements.work_experience_id],
			references: [work_experiences.id]
		})
	})
);

export const work_experiencesRelations = relations(work_experiences, ({ one, many }) => ({
	work_experience_achievements: many(work_experience_achievements),
	work_experience_projects: many(work_experience_projects),
	work_experience_technologies: many(work_experience_technologies),
	project_stories: many(project_stories),
	related_links: many(related_links),
	profile: one(profiles, {
		fields: [work_experiences.profile_id],
		references: [profiles.id]
	})
}));

export const work_experience_projectsRelations = relations(
	work_experience_projects,
	({ one, many }) => ({
		work_experience: one(work_experiences, {
			fields: [work_experience_projects.work_experience_id],
			references: [work_experiences.id]
		}),
		work_experience_project_technologies: many(work_experience_project_technologies),
		profile_document_projects: many(profile_document_projects),
		project_stories: many(project_stories),
		project_images: many(project_images),
		related_links: many(related_links)
	})
);

export const work_experience_technologiesRelations = relations(
	work_experience_technologies,
	({ one }) => ({
		work_experience: one(work_experiences, {
			fields: [work_experience_technologies.work_experience_id],
			references: [work_experiences.id]
		})
	})
);

export const work_experience_project_technologiesRelations = relations(
	work_experience_project_technologies,
	({ one }) => ({
		work_experience_project: one(work_experience_projects, {
			fields: [work_experience_project_technologies.work_experience_project_id],
			references: [work_experience_projects.id]
		})
	})
);

export const side_project_achievementsRelations = relations(
	side_project_achievements,
	({ one }) => ({
		side_project: one(side_projects, {
			fields: [side_project_achievements.side_project_id],
			references: [side_projects.id]
		})
	})
);
