import type { Actions, PageServerLoad } from './$types';
import { error, fail, redirect } from '@sveltejs/kit';
import { dbDirect as db } from '#lib/server/db/index.ts';
import { and, eq } from 'drizzle-orm';
import { posts, project_stories } from '#lib/server/db/schema.ts';
import { createPostFromStory, PostError } from '#lib/server/posts/posts.ts';
import { touchProfile } from '#lib/server/profile/touch-profile.ts';
import { serializeStarMarkdown } from '#lib/interview/star.ts';
import { isStaffViewer } from '#lib/server/auth/guards.ts';
import { ownedText, textTimeline, versionActions } from '#lib/server/texts/text-page.ts';
import { storySubjectOptions, type StorySubjectKind } from '#lib/server/profile/project-stories.ts';
import { linksFor, type RelatedLink } from '#lib/server/profile/related-links.ts';

export const load: PageServerLoad = async ({ parent, params, locals }) => {
	const { selectedProfile } = await parent();
	if (!selectedProfile) error(404, 'No profile selected');

	const storyId = parseInt(params.id);
	if (isNaN(storyId)) error(400, 'Invalid story ID');

	const story = await db.query.project_stories.findFirst({
		where: and(eq(project_stories.id, storyId), eq(project_stories.profile_id, selectedProfile.id)),
		with: {
			// Which role a linked project sits in, for the link to its page.
			work_experience_project: {
				columns: { id: true },
				with: { work_experience: { columns: { id: true } } }
			}
		}
	});
	if (!story) error(404, 'Story not found');

	const currentStar = serializeStarMarkdown(story);

	// What the story is about, as the ids the page needs to show and link to it.
	// Not a built URL: `resolve()` belongs at the href, where it can be checked
	// against the route it names.
	const subject: { kind: StorySubjectKind; id: number; roleId: number | null } | null =
		story.work_experience_id
			? { kind: 'work_experience', id: story.work_experience_id, roleId: null }
			: story.work_experience_project_id
				? {
						kind: 'work_experience_project',
						id: story.work_experience_project_id,
						roleId: story.work_experience_project?.work_experience?.id ?? null
					}
				: story.side_project_id
					? { kind: 'side_project', id: story.side_project_id, roleId: null }
					: null;

	// The subject's related links, and for a role project its role's, which is
	// what the story writer is given (storySubjectLine). Shown so the applicant
	// sees what the AI sees, and has the pages at hand while writing.
	const subjectLinks: { owner: 'role' | 'project'; links: RelatedLink[] }[] = [];
	if (subject) {
		subjectLinks.push({
			owner: subject.kind === 'work_experience' ? 'role' : 'project',
			links: await linksFor(subject.kind, subject.id)
		});
		if (subject.kind === 'work_experience_project' && subject.roleId !== null) {
			subjectLinks.push({
				owner: 'role',
				links: await linksFor('work_experience', subject.roleId)
			});
		}
	}

	return {
		story,
		...(await textTimeline(
			'story',
			storyId,
			{ text: currentStar, date: story.date_updated ?? story.date_created },
			isStaffViewer(locals)
		)),
		currentStar,
		subject,
		subjectLinks: subjectLinks.filter((group) => group.links.length > 0),
		// Everything it could be about, for the "This story is about" picker.
		subjectOptions: await storySubjectOptions(selectedProfile.id),
		profileId: selectedProfile.id,
		// Blog posts started from this story, so the page can point at them.
		posts: await db.query.posts.findMany({
			where: and(eq(posts.story_id, storyId), eq(posts.profile_id, selectedProfile.id)),
			columns: { id: true, title: true, status: true }
		})
	};
};

export const actions: Actions = {
	// Start a blog post from this story, and open it.
	writePost: async (event) => {
		const owned = await ownedText('story', event, event.params.id);
		if ('fail' in owned) return owned.fail;
		let postId: number;
		try {
			postId = (await createPostFromStory(owned.id, owned.profileId)).id;
		} catch (e) {
			if (e instanceof PostError) return fail(e.status, { error: e.message });
			throw e;
		}
		redirect(303, `/profile/posts/${postId}`);
	},

	...versionActions('story', (params) => ({ id: params.id })),

	// The title and the category save on their own, apart from the STAR versions
	// and from each other: neither writes back an old value of the other.
	saveTitle: async (event) => {
		const owned = await ownedText('story', event, event.params.id);
		if ('fail' in owned) return owned.fail;

		const title = ((await event.request.formData()).get('title') as string | null)?.trim();
		if (!title) return fail(400, { error: 'Title cannot be empty' });

		return saveDetail(owned, { title });
	},

	saveCategory: async (event) => {
		const owned = await ownedText('story', event, event.params.id);
		if ('fail' in owned) return owned.fail;

		const category = ((await event.request.formData()).get('category') as string | null)?.trim();
		return saveDetail(owned, { category: category || null });
	}
};

async function saveDetail(
	{ id, profileId }: { id: number; profileId: number },
	detail: { title: string } | { category: string | null }
) {
	await db
		.update(project_stories)
		.set({ ...detail, date_updated: new Date() })
		.where(eq(project_stories.id, id));

	await touchProfile(profileId, { printed: false });
	return { success: true };
}
