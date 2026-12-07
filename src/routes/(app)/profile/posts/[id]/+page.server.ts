/**
 * One post: its details, its cover, its text with the version timeline, and
 * the switch that puts it on the portfolio's blog.
 *
 * The text works the way a cheat sheet's does (entity-versions.ts, the
 * ConversationTimeline editor, an AI thread behind it); the rest is the
 * post's own. Publishing is an explicit action, shown beside what the leak
 * check found (server/posts/leak-check.ts) and a link to the page as a reader
 * will see it. Pictures for the body come from the media library
 * (server/posts/images.ts), which is what lets a reader's page show them.
 */

import type { Actions, PageServerLoad } from './$types';
import { error, fail, redirect } from '@sveltejs/kit';
import { asc, eq, inArray } from 'drizzle-orm';
import { dbDirect as db } from '#lib/server/db/index.ts';
import {
	posts,
	profiles,
	project_stories,
	side_projects,
	work_experience_projects,
	work_experiences
} from '#lib/server/db/schema.ts';
import { getSelectedProfileId } from '#lib/server/profile/selected-profile.ts';
import {
	buildConversation,
	deleteVersionEntry,
	POST_VERSIONS,
	recordVersionIfChanged,
	scoreVersionUse,
	trimVersionsAfter,
	type ConversationEntry,
	type DeleteScope,
	type VersionSource
} from '#lib/server/ai-chat/entity-versions.ts';
import { isGenerating } from '#lib/server/ai-chat/ai-generation-status.ts';
import { isStaffViewer } from '#lib/server/auth/guards.ts';
import {
	deletePost,
	findProfilePost,
	PostError,
	publishPost,
	setPostText,
	unpublishPost,
	updatePostDetails,
	type PostDetails
} from '#lib/server/posts/posts.ts';
import { planAllowsIndexing } from '#lib/server/posts/indexing.ts';
import { findLeaks, postLeakTerms } from '#lib/server/posts/leak-check.ts';
import { renditionUrl } from '#lib/media-library.ts';
import {
	addPostImage,
	hiddenImages,
	listPostImages,
	parseCropField,
	removePostImage
} from '#lib/server/posts/images.ts';
import { deleteUnusedRenditions } from '#lib/server/media/renditions.ts';
import { touchProfile } from '#lib/server/profile/touch-profile.ts';

export const load: PageServerLoad = async ({ parent, params, locals }) => {
	const { selectedProfile } = await parent();
	if (!selectedProfile) redirect(302, '/home');
	const postId = parseInt(params.id);
	if (isNaN(postId)) error(400, 'Invalid post');

	const post = await findProfilePost(postId, selectedProfile.id);
	if (!post) error(404, 'Post not found');

	let conversation = await buildConversation(POST_VERSIONS, postId, {
		includeRetrievalDetail: isStaffViewer(locals)
	});
	if (conversation.length === 0 && post.content) {
		const initial: ConversationEntry = {
			versionId: -1,
			type: 'manual_edit',
			content: post.content,
			aiFeedback: null,
			userRequest: null,
			date: post.date_updated ?? post.date_created ?? null
		};
		conversation = [initial];
	}

	const profileId = selectedProfile.id;
	const [roles, sideProjects, stories, profile, terms, canIndex, images, hidden] =
		await Promise.all([
			db.query.work_experiences.findMany({
				where: eq(work_experiences.profile_id, profileId),
				columns: { id: true, position: true, name: true },
				orderBy: asc(work_experiences.sort)
			}),
			db.query.side_projects.findMany({
				where: eq(side_projects.profile_id, profileId),
				columns: { id: true, name: true },
				orderBy: asc(side_projects.sort)
			}),
			db.query.project_stories.findMany({
				where: eq(project_stories.profile_id, profileId),
				columns: { id: true, title: true },
				orderBy: asc(project_stories.sort)
			}),
			db.query.profiles.findFirst({
				where: eq(profiles.id, profileId),
				columns: { slug: true, public_portfolio_theme_id: true, public_portfolio_version_id: true }
			}),
			postLeakTerms(profileId),
			planAllowsIndexing(locals.user?.id ?? null),
			listPostImages(postId),
			hiddenImages(post.content)
		]);
	const roleProjects = roles.length
		? await db.query.work_experience_projects.findMany({
				where: inArray(
					work_experience_projects.work_experience_id,
					roles.map((r) => r.id)
				),
				columns: { id: true, name: true, work_experience_id: true },
				orderBy: asc(work_experience_projects.sort)
			})
		: [];
	const roleName = new Map(roles.map((r) => [r.id, r.name]));

	return {
		post: {
			...post,
			coverUrl: renditionUrl(post.cover_id)
		},
		conversation,
		generating: await isGenerating('post', postId),
		subjects: {
			roles: roles.map((r) => ({
				id: r.id,
				label: [r.position, r.name].filter(Boolean).join(' at ')
			})),
			roleProjects: roleProjects.map((p) => ({
				id: p.id,
				label: [p.name || 'Untitled project', roleName.get(p.work_experience_id ?? -1)]
					.filter(Boolean)
					.join(' at ')
			})),
			sideProjects: sideProjects.map((p) => ({ id: p.id, label: p.name || 'Untitled project' })),
			stories: stories.map((s) => ({ id: s.id, label: s.title || 'Untitled story' }))
		},
		images,
		hiddenImages: hidden,
		leaks: findLeaks([post.title, post.summary ?? '', post.content ?? ''].join('\n\n'), terms),
		canIndex,
		profileSlug: profile?.slug ?? String(profileId),
		portfolioPublished:
			!!profile?.public_portfolio_theme_id && !!profile?.public_portfolio_version_id
	};
};

async function owned(locals: App.Locals, cookies: import('@sveltejs/kit').Cookies, raw: string) {
	const user = locals.user;
	if (!user) return { fail: fail(401, { error: 'Not authenticated' }) } as const;
	const profileId = await getSelectedProfileId(cookies, user.id);
	if (!profileId) return { fail: fail(400, { error: 'No profile selected' }) } as const;
	const postId = parseInt(raw);
	if (isNaN(postId)) return { fail: fail(400, { error: 'Invalid post' }) } as const;
	const post = await findProfilePost(postId, profileId);
	if (!post) return { fail: fail(404, { error: 'Post not found' }) } as const;
	return { post, postId, profileId, userId: user.id } as const;
}

/** A PostError becomes the form's message; anything else is a real failure. */
function asFail(e: unknown) {
	if (e instanceof PostError) return fail(e.status, { error: e.message });
	throw e;
}

function intOrNull(value: FormDataEntryValue | null): number | null {
	const n = parseInt(String(value ?? ''));
	return Number.isInteger(n) && n > 0 ? n : null;
}

export const actions: Actions = {
	/** Commit text as a new version and the post's text: the timeline's manual writer. */
	save: async ({ request, locals, cookies, params }) => {
		const o = await owned(locals, cookies, params.id);
		if ('fail' in o) return o.fail;
		const form = await request.formData();
		const content = (form.get('content') as string | null)?.trim() || null;
		const sourceRaw = form.get('source');
		const source: VersionSource =
			sourceRaw === 'ai_generation' || sourceRaw === 'ai_revision' ? sourceRaw : 'manual_edit';

		let previousContent = o.post.content?.trim() || null;
		const after = intOrNull(form.get('deleteAfterVersionId'));
		if (after) {
			previousContent = (await trimVersionsAfter(POST_VERSIONS, o.postId, after)).remainingContent;
		}
		await setPostText(o.postId, o.profileId, content);
		await recordVersionIfChanged(POST_VERSIONS, {
			entityId: o.postId,
			newContent: content,
			previousContent,
			source
		});
		return { success: true };
	},

	/** Use a version as the post's text, keeping the versions after it. */
	applyVersion: async ({ request, locals, cookies, params }) => {
		const o = await owned(locals, cookies, params.id);
		if ('fail' in o) return o.fail;
		const content = ((await request.formData()).get('content') as string | null)?.trim() || null;
		if (!content) return fail(400, { error: 'Nothing to apply' });
		await setPostText(o.postId, o.profileId, content);
		scoreVersionUse(POST_VERSIONS, o.postId, content);
		return { success: true };
	},

	/** Remove one entry from the trail, rewinding the thread to just before it. */
	deleteEntry: async ({ request, locals, cookies, params }) => {
		const o = await owned(locals, cookies, params.id);
		if ('fail' in o) return o.fail;
		const form = await request.formData();
		const versionId = intOrNull(form.get('versionId'));
		if (!versionId) return fail(400, { error: 'Invalid version' });
		const scope: DeleteScope = form.get('scope') === 'response' ? 'response' : 'turn';
		const { existed, aiChatId, liveContent, rewind } = await deleteVersionEntry(
			POST_VERSIONS,
			o.postId,
			versionId,
			{ scope, committedContent: o.post.content?.trim() || null }
		);
		if (!existed) return fail(404, { error: 'Version not found' });
		await db
			.update(posts)
			.set({
				ai_chat_id: aiChatId,
				...(rewind ? { content: liveContent, date_updated: new Date() } : {})
			})
			.where(eq(posts.id, o.postId));
		await touchProfile(o.profileId, { printed: false });
		return { success: true };
	},

	/** Title, address, summary, subject, language, canonical URL and the two switches. */
	saveDetails: async ({ request, locals, cookies, params }) => {
		const o = await owned(locals, cookies, params.id);
		if ('fail' in o) return o.fail;
		const form = await request.formData();
		const subject = String(form.get('subject') ?? '');
		const [kind, idRaw] = subject.split(':');
		const subjectId = intOrNull(idRaw ?? null);
		const details: PostDetails = {
			title: String(form.get('title') ?? ''),
			slug: String(form.get('slug') ?? ''),
			summary: String(form.get('summary') ?? ''),
			canonical_url: String(form.get('canonical_url') ?? ''),
			language: String(form.get('language') ?? ''),
			featured: form.get('featured') === 'on',
			indexable: form.get('indexable') === 'on',
			// One subject at a time: the picker is a single choice.
			work_experience_id: kind === 'role' ? subjectId : null,
			work_experience_project_id: kind === 'role_project' ? subjectId : null,
			side_project_id: kind === 'side_project' ? subjectId : null,
			story_id: kind === 'story' ? subjectId : null
		};
		try {
			await updatePostDetails(o.postId, o.profileId, details);
		} catch (e) {
			return asFail(e);
		}
		return { success: true, saved: 'details' };
	},

	publish: async ({ locals, cookies, params }) => {
		const o = await owned(locals, cookies, params.id);
		if ('fail' in o) return o.fail;
		try {
			await publishPost(o.postId, o.profileId);
		} catch (e) {
			return asFail(e);
		}
		return { success: true, saved: 'published' };
	},

	unpublish: async ({ locals, cookies, params }) => {
		const o = await owned(locals, cookies, params.id);
		if ('fail' in o) return o.fail;
		await unpublishPost(o.postId, o.profileId);
		return { success: true, saved: 'unpublished' };
	},

	/** Draw a picture from the library for the body; the page hands back its Markdown. */
	addImage: async ({ request, locals, cookies, params }) => {
		const o = await owned(locals, cookies, params.id);
		if ('fail' in o) return o.fail;
		const form = await request.formData();
		const itemId = intOrNull(form.get('itemId'));
		if (!itemId) return fail(400, { error: 'Choose a picture' });
		try {
			const image = await addPostImage(
				o.postId,
				o.profileId,
				itemId,
				parseCropField(form.get('crop'))
			);
			return { success: true, image };
		} catch (e) {
			return asFail(e);
		}
	},

	removeImage: async ({ request, locals, cookies, params }) => {
		const o = await owned(locals, cookies, params.id);
		if ('fail' in o) return o.fail;
		const renditionId = String((await request.formData()).get('renditionId') ?? '');
		if (!(await removePostImage(o.postId, renditionId))) {
			return fail(404, { error: 'Picture not found' });
		}
		return { success: true };
	},

	delete: async ({ locals, cookies, params }) => {
		const o = await owned(locals, cookies, params.id);
		if ('fail' in o) return o.fail;
		// The post's pictures go with it; their renditions too when nothing else uses them.
		const images = await listPostImages(o.postId);
		await deletePost(o.postId, o.profileId);
		await deleteUnusedRenditions(images.map((i) => i.renditionId));
		redirect(303, '/profile/posts');
	}
};
