/**
 * Stories.
 */
import { db } from '#lib/server/db/index.ts';
import { and, desc, eq } from 'drizzle-orm';
import { project_stories } from '#lib/server/db/schema.ts';
import { STORY_VERSIONS } from '#lib/server/ai-chat/entity-versions.ts';
import { parseStarMarkdown, serializeStarMarkdown } from '#lib/interview/star.ts';
import { touchProfile } from '#lib/server/profile/touch-profile.ts';
import { storySubjectOptions } from '#lib/server/profile/project-stories.ts';
import { STORY_SUBJECT_KINDS } from '#lib/server/validation/api-schemas.ts';
import { type CreatableKindDef, type TextParts, TITLE_MAX, nextSort } from './types';

const NEWEST_STORIES = [desc(project_stories.id)];

const SECTION_COLUMNS = {
	situation: true,
	task: true,
	action: true,
	result: true,
	reflection: true
} as const;

async function writeSections(id: number, profileId: number, sections: TextParts): Promise<void> {
	await db
		.update(project_stories)
		.set({
			situation: sections.situation ?? null,
			task: sections.task ?? null,
			action: sections.action ?? null,
			result: sections.result ?? null,
			reflection: sections.reflection ?? null,
			date_updated: new Date()
		})
		.where(and(eq(project_stories.id, id), eq(project_stories.profile_id, profileId)));

	await touchProfile(profileId, { printed: false });
}

/**
 * A story's committed text is assembled, not stored.
 *
 * `project_stories` keeps the five STAR sections in their own columns and the
 * trail carries one canonical markdown document per version, so the comparison
 * "is the newest version what the story says" only means anything through
 * `serializeStarMarkdown`. See $lib/interview/star.
 */
export const storyKind: CreatableKindDef = {
	kind: 'story',
	noun: 'story',
	// No page lists every story: each shows on the role or project it is about,
	// and the Experience list holds the ones about nothing. Experience is where
	// both start, so it is what "their … page" names.
	collection: { name: 'Experience', path: '/profile/work-experience' },
	versions: STORY_VERSIONS,
	list: async (profileId, opts) => {
		const rows = await db.query.project_stories.findMany({
			where: eq(project_stories.profile_id, profileId),
			columns: {
				id: true,
				title: true,
				...SECTION_COLUMNS
			},
			orderBy: NEWEST_STORIES,
			limit: opts.limit
		});
		return rows.map((row) => ({
			id: row.id,
			label: row.title || 'Untitled story',
			applicationId: null,
			committed: serializeStarMarkdown(row) || null,
			path: `/profile/stories/${row.id}`
		}));
	},
	read: async (id, profileId) => {
		const row = await db.query.project_stories.findFirst({
			where: and(eq(project_stories.id, id), eq(project_stories.profile_id, profileId)),
			columns: {
				id: true,
				title: true,
				...SECTION_COLUMNS
			}
		});
		if (!row) return null;
		return {
			id: row.id,
			label: row.title || 'Untitled story',
			applicationId: null,
			committed: serializeStarMarkdown(row) || null,
			path: `/profile/stories/${row.id}`
		};
	},
	create: {
		owner: 'profile',
		field: 'story_title',
		decides: 'title',
		maxLength: TITLE_MAX,
		examples: ['Scaling the billing service', 'Leading a team through a reorg'],
		about: {
			kindField: 'story_about_kind',
			idField: 'story_about_id',
			kinds: STORY_SUBJECT_KINDS,
			contract: `- "story_about_kind" and "story_about_id" are optional, and say what the story
  is about: one of their roles ("work_experience"), a project in a role
  ("work_experience_project") or a side project ("side_project"), by its id.
  Send both or neither. Leave them out for a story not tied to one of these.`,
			options: storySubjectOptions
		},
		insert: async (profileId, title, _name, about) => {
			const [row] = await db
				.insert(project_stories)
				.values({
					title,
					work_experience_id: about?.kind === 'work_experience' ? about.id : null,
					work_experience_project_id: about?.kind === 'work_experience_project' ? about.id : null,
					side_project_id: about?.kind === 'side_project' ? about.id : null,
					profile_id: profileId,
					sort: await nextSort(project_stories, profileId),
					date_created: new Date()
				})
				.returning({ id: project_stories.id, title: project_stories.title });

			await touchProfile(profileId, { printed: false });

			return {
				id: row.id,
				label: row.title || 'Untitled story',
				applicationId: null,
				// Every STAR section is empty, so there is nothing to serialize. Null
				// rather than "" for the same reason the reads use it: it is what an
				// unwritten text holds, and `currentText` compares against it.
				committed: null,
				path: `/profile/stories/${row.id}`
			};
		},

		remove: async (id, profileId) => {
			await db
				.delete(project_stories)
				.where(and(eq(project_stories.id, id), eq(project_stories.profile_id, profileId)));

			await touchProfile(profileId, { printed: false });
		}
	},

	// The one kind with no column to write. Parsed back into its five, which is
	// the exact inverse of the `serializeStarMarkdown` its reads go out through
	// — so a version committed here round-trips to the text it was taken from.
	setText: (id, profileId, content) => writeSections(id, profileId, parseStarMarkdown(content)),

	parts: {
		read: async (id, profileId) =>
			(await db.query.project_stories.findFirst({
				where: and(eq(project_stories.id, id), eq(project_stories.profile_id, profileId)),
				columns: SECTION_COLUMNS
			})) ?? null,
		write: writeSections
	}
};
