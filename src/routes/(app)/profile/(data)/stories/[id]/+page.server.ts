import type { Actions, PageServerLoad } from './$types';
import { error, fail, redirect } from '@sveltejs/kit';
import { dbDirect as db } from '#lib/server/db/index.ts';
import { and, eq } from 'drizzle-orm';
import { posts, project_stories } from '#lib/server/db/schema.ts';
import { createPostFromStory, PostError } from '#lib/server/posts/posts.ts';
import { getSelectedProfileId } from '#lib/server/profile/selected-profile.ts';
import { touchProfile } from '#lib/server/profile/touch-profile.ts';
import {
	buildConversation,
	type ConversationEntry,
	deleteVersionEntry,
	ensureBaselineVersion,
	recordVersionIfChanged,
	type DeleteScope,
	scoreVersionUse,
	STORY_VERSIONS,
	trimVersionsAfter,
	type VersionSource
} from '#lib/server/ai-chat/entity-versions.ts';
import { parseStarMarkdown, serializeStarMarkdown } from '#lib/interview/star.ts';
import { isGenerating } from '#lib/server/ai-chat/ai-generation-status.ts';
import { isStaffViewer } from '#lib/server/auth/guards.ts';
import { TEXT_KINDS } from '#lib/server/texts/profile-texts.ts';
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

	// The version trail (oldest→newest) drives the timeline editor.
	let conversation = await buildConversation(STORY_VERSIONS, storyId, {
		includeRetrievalDetail: isStaffViewer(locals)
	});

	// A story authored via the manual form (before any AI turn) has no version
	// rows — surface its STAR content as an initial manual version so the timeline
	// isn't blank. Once any real version is recorded this no longer fires.
	const currentStar = serializeStarMarkdown(story);
	if (conversation.length === 0 && currentStar) {
		const initial: ConversationEntry = {
			versionId: -1,
			type: 'manual_edit',
			content: currentStar,
			aiFeedback: null,
			userRequest: null,
			date: story.date_updated ?? story.date_created ?? null
		};
		conversation = [initial];
	}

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
		conversation,
		currentStar,
		subject,
		subjectLinks: subjectLinks.filter((group) => group.links.length > 0),
		// Everything it could be about, for the "This story is about" picker.
		subjectOptions: await storySubjectOptions(selectedProfile.id),
		profileId: selectedProfile.id,
		generating: await isGenerating('story', storyId),
		// Blog posts started from this story, so the page can point at them.
		posts: await db.query.posts.findMany({
			where: and(eq(posts.story_id, storyId), eq(posts.profile_id, selectedProfile.id)),
			columns: { id: true, title: true, status: true }
		})
	};
};

/** STAR columns of a project_stories row for a DB update. */
function starColumns(markdown: string | null) {
	const f = parseStarMarkdown(markdown);
	return {
		situation: f.situation,
		task: f.task,
		action: f.action,
		result: f.result,
		reflection: f.reflection
	};
}

/** Verify the story belongs to a profile the user owns; returns it or a fail. */
async function loadOwnedStory(
	locals: App.Locals,
	cookies: import('@sveltejs/kit').Cookies,
	idRaw: string
) {
	const user = locals.user;
	if (!user) {
		return { fail: fail(401, { error: 'Not authenticated' }) } as const;
	}

	const profileId = await getSelectedProfileId(cookies, user.id);
	if (!profileId) {
		return { fail: fail(400, { error: 'No profile selected' }) } as const;
	}

	const storyId = parseInt(idRaw);
	if (isNaN(storyId)) {
		return { fail: fail(400, { error: 'Invalid story ID' }) } as const;
	}

	const story = await db.query.project_stories.findFirst({
		where: and(eq(project_stories.id, storyId), eq(project_stories.profile_id, profileId))
	});
	if (!story) return { fail: fail(404, { error: 'Story not found' }) } as const;

	return { story, storyId, profileId } as const;
}

export const actions: Actions = {
	// Start a blog post from this story, and open it.
	writePost: async ({ locals, cookies, params }) => {
		const owned = await loadOwnedStory(locals, cookies, params.id);
		if ('fail' in owned) return owned.fail;
		let postId: number;
		try {
			postId = (await createPostFromStory(owned.storyId, owned.profileId)).id;
		} catch (e) {
			if (e instanceof PostError) return fail(e.status, { error: e.message });
			throw e;
		}
		redirect(303, `/profile/posts/${postId}`);
	},

	// Commit STAR content as a new version and the live story. The timeline's
	// version writer for manual edits + the composer's "save my version". AI turns
	// append their own versions server-side.
	save: async ({ request, locals, cookies, params }) => {
		const owned = await loadOwnedStory(locals, cookies, params.id);
		if ('fail' in owned) return owned.fail;
		const { story, storyId, profileId } = owned;

		const formData = await request.formData();
		const raw = (formData.get('content') as string | null) ?? '';
		// Normalize to canonical STAR markdown so it round-trips with the columns.
		const content = serializeStarMarkdown(parseStarMarkdown(raw)) || null;
		const deleteAfterVersionId = formData.get('deleteAfterVersionId');

		const sourceRaw = formData.get('source');
		const source: VersionSource =
			sourceRaw === 'ai_generation' || sourceRaw === 'ai_revision' ? sourceRaw : 'manual_edit';

		const previousStar = serializeStarMarkdown(story) || null;

		// Rewinding onto an earlier version makes *that* version what the save is a
		// change to, not the STAR fields the trimmed versions had left behind.
		let previousContent = previousStar;
		if (deleteAfterVersionId) {
			const afterId = parseInt(deleteAfterVersionId as string);
			if (!isNaN(afterId)) {
				const { remainingContent } = await trimVersionsAfter(STORY_VERSIONS, storyId, afterId);
				previousContent = remainingContent;
			}
		}

		await ensureBaselineVersion(STORY_VERSIONS, storyId, previousStar);

		await db
			.update(project_stories)
			.set({
				...starColumns(content),
				date_updated: new Date()
			})
			.where(eq(project_stories.id, storyId));

		await recordVersionIfChanged(STORY_VERSIONS, {
			entityId: storyId,
			newContent: content,
			previousContent,
			source
		});

		await touchProfile(profileId, { printed: false });
		return { success: true };
	},

	// Apply a specific version's content as the live story, without trimming later
	// versions — a non-destructive "use this version". No new version recorded.
	applyVersion: async ({ request, locals, cookies, params }) => {
		const owned = await loadOwnedStory(locals, cookies, params.id);
		if ('fail' in owned) return owned.fail;
		const { storyId, profileId } = owned;

		const formData = await request.formData();
		const content = (formData.get('content') as string | null)?.trim() || null;
		if (!content) return fail(400, { error: 'Nothing to apply' });

		// One definition of "put this text on the row", shared with the MCP verb
		// that asks for the same thing. Four copies of this update is what it
		// replaces, and the story's was the one worth not having twice: its
		// markdown has to fan back out into five columns.
		await TEXT_KINDS.story.setText(storyId, profileId, content);
		scoreVersionUse(TEXT_KINDS.story.versions, storyId, content);

		return { success: true };
	},

	// Remove one entry from the story's version trail, rewinding the thread to
	// just before it. `scope` says whether the applicant's own message survives.
	deleteEntry: async ({ request, locals, cookies, params }) => {
		const owned = await loadOwnedStory(locals, cookies, params.id);
		if ('fail' in owned) return owned.fail;
		const { story, storyId, profileId } = owned;

		const formData = await request.formData();
		const versionId = parseInt(formData.get('versionId') as string);
		if (isNaN(versionId)) return fail(400, { error: 'Invalid version' });
		const scope: DeleteScope = formData.get('scope') === 'response' ? 'response' : 'turn';

		const { existed, aiChatId, liveContent, rewind } = await deleteVersionEntry(
			STORY_VERSIONS,
			storyId,
			versionId,
			{ scope, committedContent: serializeStarMarkdown(story) || null }
		);
		if (!existed) return fail(404, { error: 'Version not found' });

		await db
			.update(project_stories)
			.set({
				ai_chat_id: aiChatId,
				// The STAR columns only move when the delete took the version they
				// were showing; a deliberate pick further back stands.
				...(rewind ? starColumns(liveContent) : {})
			})
			.where(eq(project_stories.id, storyId));

		await touchProfile(profileId, { printed: false });
		return { success: true };
	},

	// Persist title + category — a separate concern from STAR versioning.
	saveMeta: async ({ request, locals, cookies, params }) => {
		const owned = await loadOwnedStory(locals, cookies, params.id);
		if ('fail' in owned) return owned.fail;
		const { storyId, profileId } = owned;

		const formData = await request.formData();
		const title = (formData.get('title') as string | null)?.trim();
		const category = (formData.get('category') as string | null)?.trim() || null;
		if (!title) return fail(400, { error: 'Title cannot be empty' });

		await db
			.update(project_stories)
			.set({
				title,
				category,
				date_updated: new Date()
			})
			.where(eq(project_stories.id, storyId));

		await touchProfile(profileId, { printed: false });
		return { success: true };
	}
};
