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
	profiles,
	project_stories,
	side_projects,
	work_experience_projects,
	work_experiences
} from '#lib/server/db/schema.ts';
import { isStaffViewer } from '#lib/server/auth/guards.ts';
import { ownedText, textTimeline, versionActions } from '#lib/server/texts/text-page.ts';
import {
	deletePost,
	findProfilePost,
	PostError,
	publishPost,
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

export const load: PageServerLoad = async ({ parent, params, locals }) => {
	const { selectedProfile } = await parent();
	if (!selectedProfile) redirect(302, '/home');
	const postId = parseInt(params.id);
	if (isNaN(postId)) error(400, 'Invalid post');

	const post = await findProfilePost(postId, selectedProfile.id);
	if (!post) error(404, 'Post not found');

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
		...(await textTimeline(
			'post',
			postId,
			{ text: post.content, date: post.date_updated ?? post.date_created },
			isStaffViewer(locals)
		)),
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
	...versionActions('post', (params) => ({ id: params.id })),

	/** Title, address, summary, subject, language, canonical URL and the two switches. */
	saveDetails: async (event) => {
		const o = await ownedText('post', event, event.params.id);
		if ('fail' in o) return o.fail;
		const form = await event.request.formData();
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
			await updatePostDetails(o.id, o.profileId, details);
		} catch (e) {
			return asFail(e);
		}
		return { success: true, saved: 'details' };
	},

	publish: async (event) => {
		const o = await ownedText('post', event, event.params.id);
		if ('fail' in o) return o.fail;
		try {
			await publishPost(o.id, o.profileId);
		} catch (e) {
			return asFail(e);
		}
		return { success: true, saved: 'published' };
	},

	unpublish: async (event) => {
		const o = await ownedText('post', event, event.params.id);
		if ('fail' in o) return o.fail;
		await unpublishPost(o.id, o.profileId);
		return { success: true, saved: 'unpublished' };
	},

	/** Draw a picture from the library for the body; the page hands back its Markdown. */
	addImage: async (event) => {
		const o = await ownedText('post', event, event.params.id);
		if ('fail' in o) return o.fail;
		const form = await event.request.formData();
		const itemId = intOrNull(form.get('itemId'));
		if (!itemId) return fail(400, { error: 'Choose a picture' });
		try {
			const image = await addPostImage(o.id, o.profileId, itemId, parseCropField(form.get('crop')));
			return { success: true, image };
		} catch (e) {
			return asFail(e);
		}
	},

	removeImage: async (event) => {
		const o = await ownedText('post', event, event.params.id);
		if ('fail' in o) return o.fail;
		const renditionId = String((await event.request.formData()).get('renditionId') ?? '');
		if (!(await removePostImage(o.id, renditionId))) {
			return fail(404, { error: 'Picture not found' });
		}
		return { success: true };
	},

	delete: async (event) => {
		const o = await ownedText('post', event, event.params.id);
		if ('fail' in o) return o.fail;
		// The post's pictures go with it; their renditions too when nothing else uses them.
		const images = await listPostImages(o.id);
		await deletePost(o.id, o.profileId);
		await deleteUnusedRenditions(images.map((i) => i.renditionId));
		redirect(303, '/profile/posts');
	}
};
