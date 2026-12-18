/**
 * Stories by what they are about.
 *
 * A story can be about a role, a project in one, a side project, or nothing
 * (planning: STORIES-ON-THE-PROFILE.md). The role and project pages ask the
 * same two questions (what is linked here, and what else could be linked), and
 * the Experience list asks for all of them grouped by subject (how many each
 * role has, and which are about nothing yet), so all three ask here.
 *
 * One query, split in JS, rather than queries with complementary WHERE clauses:
 * a profile's stories are a short list (they are hand-written, one per
 * interview anecdote), and every caller needs the subjects' names anyway, which
 * is the same join either way.
 */

import { asc, eq } from 'drizzle-orm';
import { dbDirect as db } from '#lib/server/db/index.ts';
import { project_stories } from '#lib/server/db/schema.ts';
import type { PinnedProject } from '#lib/server/documents/retrieval.ts';
import type { STORY_SUBJECT_KINDS } from '#lib/server/validation/api-schemas.ts';
import { formatRelatedLinks, linksFor } from '#lib/server/profile/related-links.ts';

/** What a story can be about. */
export type StorySubjectKind = (typeof STORY_SUBJECT_KINDS)[number];

export interface StoryListRow {
	id: number;
	title: string | null;
	category: string | null;
	/** Where a candidate is linked now, when that is somewhere else. */
	linkedElsewhere?: string | null;
}

/** A story about one of a role's projects, shown on the role's page under that project. */
export interface ProjectStoryRow extends StoryListRow {
	projectId: number;
	project: string | null;
}

export interface SubjectStories {
	stories: StoryListRow[];
	candidates: StoryListRow[];
	/**
	 * For a role: the stories about its projects. The role's page lists them
	 * beside its own, so one page holds everything there is to tell about that
	 * job. Empty for a project or a side project.
	 */
	fromProjects: ProjectStoryRow[];
}

/** "Lead developer at Acme Corp", or whichever half the row has. */
export function roleLabel(role: { position?: string | null; name?: string | null }): string {
	const position = role.position?.trim();
	const company = role.name?.trim();
	if (position && company) return `${position} at ${company}`;
	return position || company || 'Untitled role';
}

async function storiesWithSubjects(profileId: number) {
	return db.query.project_stories.findMany({
		where: eq(project_stories.profile_id, profileId),
		orderBy: [asc(project_stories.sort), asc(project_stories.id)],
		columns: {
			id: true,
			title: true,
			category: true,
			situation: true,
			task: true,
			action: true,
			result: true,
			reflection: true
		},
		with: {
			work_experience: { columns: { id: true, name: true, position: true } },
			work_experience_project: {
				columns: { id: true, name: true },
				with: { work_experience: { columns: { id: true } } }
			},
			side_project: { columns: { id: true, name: true } }
		}
	});
}

type StoryWithSubjects = Awaited<ReturnType<typeof storiesWithSubjects>>[number];

function subjectName(row: StoryWithSubjects): string | null {
	if (row.work_experience) return roleLabel(row.work_experience);
	return row.work_experience_project?.name ?? row.side_project?.name ?? null;
}

/** The stories about one role or project, and the ones that could be linked to it. */
export async function storiesAbout(
	kind: StorySubjectKind,
	subjectId: number,
	profileId: number
): Promise<SubjectStories> {
	const rows = await storiesWithSubjects(profileId);

	const stories: StoryListRow[] = [];
	const candidates: StoryListRow[] = [];
	const fromProjects: ProjectStoryRow[] = [];

	for (const row of rows) {
		const linkedHere =
			kind === 'side_project'
				? row.side_project?.id === subjectId
				: kind === 'work_experience'
					? row.work_experience?.id === subjectId
					: row.work_experience_project?.id === subjectId;

		if (linkedHere) {
			stories.push({ id: row.id, title: row.title, category: row.category });
			continue;
		}

		const project = row.work_experience_project;
		if (kind === 'work_experience' && project && project.work_experience?.id === subjectId) {
			fromProjects.push({
				id: row.id,
				title: row.title,
				category: row.category,
				projectId: project.id,
				project: project.name ?? null
			});
		}

		// A story already about something else is still offerable (moving one is a
		// legitimate correction), but the list says where it is, so linking it here
		// is a decision rather than a surprise.
		candidates.push({
			id: row.id,
			title: row.title,
			category: row.category,
			linkedElsewhere: subjectName(row)
		});
	}

	return { stories, candidates, fromProjects };
}

/** One story in the profile-wide list. */
export interface ProfileStoryRow {
	id: number;
	title: string | null;
	category: string | null;
	/** Whether any STAR field has text yet. */
	written: boolean;
	/** A role project's name, when the story is about one, shown under its role. */
	project: string | null;
}

/** A heading in the profile-wide list and the stories under it. */
export interface StoryGroup {
	/** Stable key for the list: `role-3`, `side-7`, `none`. */
	key: string;
	kind: 'work_experience' | 'side_project' | 'none';
	/** The role's or side project's id, for a link to its page. */
	id: number | null;
	label: string;
	stories: ProfileStoryRow[];
}

/**
 * Every story on the profile, grouped by what it is about: each role with the
 * stories about it and about its projects, each side project, and the stories
 * about nothing in particular. Roles come in the profile's own order, so the
 * list reads like the CV; a role or side project with no stories is left out.
 *
 * The Experience list reads it for a count per role and for the stories that
 * are about nothing yet, which have no other page to show on.
 */
export async function profileStoryGroups(profileId: number): Promise<StoryGroup[]> {
	const [rows, roles, sideProjects] = await Promise.all([
		storiesWithSubjects(profileId),
		db.query.work_experiences.findMany({
			where: (t, { eq }) => eq(t.profile_id, profileId),
			orderBy: (t, { asc, desc }) => [asc(t.sort), desc(t.start_date), asc(t.id)],
			columns: { id: true, name: true, position: true }
		}),
		db.query.side_projects.findMany({
			where: (t, { eq }) => eq(t.profile_id, profileId),
			orderBy: (t, { asc, desc }) => [asc(t.sort), desc(t.start_date), asc(t.id)],
			columns: { id: true, name: true }
		})
	]);

	const byRole = new Map<number, ProfileStoryRow[]>();
	const bySide = new Map<number, ProfileStoryRow[]>();
	const unlinked: ProfileStoryRow[] = [];

	const push = <K>(map: Map<K, ProfileStoryRow[]>, key: K, row: ProfileStoryRow) => {
		const list = map.get(key);
		if (list) list.push(row);
		else map.set(key, [row]);
	};

	for (const row of rows) {
		const base = {
			id: row.id,
			title: row.title,
			category: row.category,
			written: !!(row.situation || row.task || row.action || row.result || row.reflection)
		};
		const projectRole = row.work_experience_project?.work_experience?.id;
		if (row.work_experience) {
			push(byRole, row.work_experience.id, { ...base, project: null });
		} else if (row.work_experience_project && projectRole) {
			push(byRole, projectRole, { ...base, project: row.work_experience_project.name ?? null });
		} else if (row.side_project) {
			push(bySide, row.side_project.id, { ...base, project: null });
		} else {
			unlinked.push({ ...base, project: null });
		}
	}

	const groups: StoryGroup[] = [];
	for (const role of roles) {
		const stories = byRole.get(role.id);
		if (stories) {
			groups.push({
				key: `role-${role.id}`,
				kind: 'work_experience',
				id: role.id,
				label: roleLabel(role),
				stories
			});
		}
	}
	for (const sp of sideProjects) {
		const stories = bySide.get(sp.id);
		if (stories) {
			groups.push({
				key: `side-${sp.id}`,
				kind: 'side_project',
				id: sp.id,
				label: sp.name || 'Untitled project',
				stories
			});
		}
	}
	if (unlinked.length) {
		groups.push({ key: 'none', kind: 'none', id: null, label: 'Not linked', stories: unlinked });
	}
	return groups;
}

/** A role, project or side project a story could be linked to, for the editor's picker. */
export interface StorySubjectOption {
	kind: StorySubjectKind;
	id: number;
	label: string;
}

/**
 * Everything on the profile a story can be about, in the order the picker
 * shows them: each role followed by its projects, then the side projects.
 */
export async function storySubjectOptions(profileId: number): Promise<StorySubjectOption[]> {
	const [roles, sideProjects] = await Promise.all([
		db.query.work_experiences.findMany({
			where: (t, { eq }) => eq(t.profile_id, profileId),
			orderBy: (t, { asc, desc }) => [asc(t.sort), desc(t.start_date), asc(t.id)],
			columns: { id: true, name: true, position: true },
			with: {
				work_experience_projects: {
					columns: { id: true, name: true },
					orderBy: (t, { asc }) => [asc(t.sort), asc(t.id)]
				}
			}
		}),
		db.query.side_projects.findMany({
			where: (t, { eq }) => eq(t.profile_id, profileId),
			orderBy: (t, { asc, desc }) => [asc(t.sort), desc(t.start_date), asc(t.id)],
			columns: { id: true, name: true }
		})
	]);

	const options: StorySubjectOption[] = [];
	for (const role of roles) {
		const label = roleLabel(role);
		options.push({ kind: 'work_experience', id: role.id, label });
		for (const project of role.work_experience_projects) {
			options.push({
				kind: 'work_experience_project',
				id: project.id,
				label: `${project.name || 'Untitled project'} (${label})`
			});
		}
	}
	for (const sp of sideProjects) {
		options.push({ kind: 'side_project', id: sp.id, label: sp.name || 'Untitled project' });
	}
	return options;
}

/**
 * The project a story is about, in the shape the retrieval layer pins with.
 *
 * Both the initial draft and every followup turn need this, and a story is
 * about one project or none, so the "which column won" decision is made once
 * here rather than as the same nested ternary in two generators. A story about
 * a role pins nothing here: the role is in the profile blob the prompt already
 * carries, and `storySubjectLine` names it (see profile-story.ts).
 */
export function pinnedProjectForStory(story: {
	work_experience_project_id?: number | null;
	side_project_id?: number | null;
}): PinnedProject | undefined {
	if (story.work_experience_project_id) {
		return { kind: 'work_experience_project', id: story.work_experience_project_id };
	}
	if (story.side_project_id) {
		return { kind: 'side_project', id: story.side_project_id };
	}
	return undefined;
}

/**
 * What a story is about, as lines for the prompt's story brief, or null.
 *
 * A role is named: it is already in the profile data every story prompt
 * carries (work experiences are a core field), so what the writer needs is
 * which of the roles to write from. The name also goes into the retrieval
 * query, so that role's projects rank first. A project is pinned into
 * retrieval instead (`pinnedProjectForStory`), so it is not named here.
 *
 * Either way the subject's related links follow, with the applicant's note on
 * each; a role project's role's links too, since a page about the employer
 * (the agency it worked with, the product it sold) is context for every
 * project there. Nothing else carries them to the model.
 */
export async function storySubjectLine(story: {
	work_experience_id?: number | null;
	work_experience_project_id?: number | null;
	side_project_id?: number | null;
}): Promise<string | null> {
	const lines: string[] = [];

	if (story.work_experience_id) {
		const role = await db.query.work_experiences.findFirst({
			where: (t, { eq }) => eq(t.id, story.work_experience_id!),
			columns: { name: true, position: true, start_date: true, end_date: true }
		});
		if (!role) return null;
		const years = [role.start_date?.slice(0, 4), role.end_date?.slice(0, 4) ?? 'now']
			.filter(Boolean)
			.join('–');
		lines.push(
			`About the applicant's role as ${roleLabel(role)}${role.start_date ? ` (${years})` : ''}. Write it from that role's experience in their profile.`,
			formatRelatedLinks('this role', await linksFor('work_experience', story.work_experience_id))
		);
	} else if (story.work_experience_project_id) {
		const project = await db.query.work_experience_projects.findFirst({
			where: (t, { eq }) => eq(t.id, story.work_experience_project_id!),
			columns: { name: true, work_experience_id: true },
			with: { work_experience: { columns: { name: true, position: true } } }
		});
		if (!project) return null;
		lines.push(
			formatRelatedLinks(
				`the project "${project.name || 'Untitled project'}"`,
				await linksFor('work_experience_project', story.work_experience_project_id)
			)
		);
		if (project.work_experience_id && project.work_experience) {
			lines.push(
				formatRelatedLinks(
					`the role it was part of, ${roleLabel(project.work_experience)}`,
					await linksFor('work_experience', project.work_experience_id)
				)
			);
		}
	} else if (story.side_project_id) {
		const project = await db.query.side_projects.findFirst({
			where: (t, { eq }) => eq(t.id, story.side_project_id!),
			columns: { name: true }
		});
		if (!project) return null;
		lines.push(
			formatRelatedLinks(
				`the side project "${project.name || 'Untitled project'}"`,
				await linksFor('side_project', story.side_project_id)
			)
		);
	}

	const text = lines.filter(Boolean).join('\n\n');
	return text || null;
}
