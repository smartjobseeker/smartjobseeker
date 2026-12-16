/**
 * Blog posts: the rows, their ownership, and every write the app makes to one.
 *
 * A post belongs to a profile (`posts.profile_id`), so naming one is a WHERE
 * clause, and a post outside the profile reads as one that does not exist.
 * The routes, the assistant's capabilities and the MCP tools all come through
 * here, so the rules a post is held to are written once. See planning/BLOG.md
 * in sjs-ops for why the blog is a section of the portfolio rather than a
 * publishing platform.
 *
 * What is NOT here is the text's history: a post keeps an append-only trail of
 * versions like the other texts (entity-versions.ts, POST_VERSIONS), and the
 * editor and the AI turns write it the way they write a story's.
 */

import { and, desc, eq } from 'drizzle-orm';
import { freeSlug, isValidSlug } from './slug';
import { dbDirect as db } from '#lib/server/db/index.ts';
import {
	posts,
	project_stories,
	side_projects,
	work_experience_projects,
	work_experiences
} from '#lib/server/db/schema.ts';
import { checkPublicHttpUrl } from '#lib/server/net/public-url.ts';
import { serializeStarMarkdown } from '#lib/interview/star.ts';
import { touchProfile } from '#lib/server/profile/touch-profile.ts';
import {
	POST_VERSIONS,
	ensureBaselineVersion,
	recordVersion,
	type VersionSource
} from '#lib/server/ai-chat/entity-versions.ts';

export { freeSlug, isValidSlug, slugify, POST_SLUG_MAX } from './slug';

export type Post = typeof posts.$inferSelect;

export const POST_STATUSES = ['draft', 'published', 'unpublished'] as const;
export type PostStatus = (typeof POST_STATUSES)[number];

/** Longest title and summary a post takes. */
export const POST_TITLE_MAX = 255;
export const POST_SUMMARY_MAX = 500;

/** A refusal the caller can show as it is. */
export class PostError extends Error {
	constructor(
		message: string,
		readonly status = 400
	) {
		super(message);
	}
}

/** A language code as the page's `lang` takes it: `en`, `nl`, `pt-BR`. Pure. */
export function normalizeLanguage(value: string | null | undefined): string | null {
	const v = value?.trim();
	if (!v) return null;
	if (!/^[a-zA-Z]{2,3}(-[a-zA-Z0-9]{2,8})?$/.test(v)) {
		throw new PostError('Use a language code like "en" or "pt-BR".');
	}
	const [lang, region] = v.split('-');
	return region ? `${lang.toLowerCase()}-${region.toUpperCase()}` : lang.toLowerCase();
}

/** The post, when it is this profile's. */
export async function findProfilePost(postId: number, profileId: number): Promise<Post | null> {
	const row = await db.query.posts.findFirst({
		where: and(eq(posts.id, postId), eq(posts.profile_id, profileId))
	});
	return row ?? null;
}

/** Every post on the profile, the newest first: drafts by their last edit, the rest by date. */
export async function listProfilePosts(profileId: number): Promise<Post[]> {
	return db.query.posts.findMany({
		where: eq(posts.profile_id, profileId),
		orderBy: [desc(posts.published_at), desc(posts.date_updated)]
	});
}

/** The subject links a post may carry, as ids. */
export interface PostSubject {
	work_experience_id?: number | null;
	work_experience_project_id?: number | null;
	side_project_id?: number | null;
	story_id?: number | null;
}

/**
 * Refuse a link to a row on another profile.
 *
 * Every id is checked against this profile, so a form or an agent cannot
 * attach a post to somebody else's role and have the portfolio name it.
 */
async function checkSubject(profileId: number, subject: PostSubject): Promise<void> {
	const fail = () => {
		throw new PostError('That role, project or story is not on this profile.');
	};
	if (subject.work_experience_id) {
		const row = await db.query.work_experiences.findFirst({
			where: and(
				eq(work_experiences.id, subject.work_experience_id),
				eq(work_experiences.profile_id, profileId)
			),
			columns: { id: true }
		});
		if (!row) fail();
	}
	if (subject.work_experience_project_id) {
		const row = await db
			.select({ id: work_experience_projects.id })
			.from(work_experience_projects)
			.innerJoin(
				work_experiences,
				eq(work_experiences.id, work_experience_projects.work_experience_id)
			)
			.where(
				and(
					eq(work_experience_projects.id, subject.work_experience_project_id),
					eq(work_experiences.profile_id, profileId)
				)
			)
			.limit(1);
		if (row.length === 0) fail();
	}
	if (subject.side_project_id) {
		const row = await db.query.side_projects.findFirst({
			where: and(
				eq(side_projects.id, subject.side_project_id),
				eq(side_projects.profile_id, profileId)
			),
			columns: { id: true }
		});
		if (!row) fail();
	}
	if (subject.story_id) {
		const row = await db.query.project_stories.findFirst({
			where: and(
				eq(project_stories.id, subject.story_id),
				eq(project_stories.profile_id, profileId)
			),
			columns: { id: true }
		});
		if (!row) fail();
	}
}

export interface NewPost extends PostSubject {
	profileId: number;
	title: string;
	summary?: string | null;
	/** The first version's text, when the post starts with one. */
	content?: string | null;
	/** Who wrote that first version. */
	source?: VersionSource;
	language?: string | null;
}

/**
 * Start a draft. A new draft applies at once, like a new story: it is the
 * applicant's own, private, and one click deletes it.
 */
export async function createPost(input: NewPost): Promise<Post> {
	const title = input.title.trim();
	if (!title) throw new PostError('Give the post a title.');
	if (title.length > POST_TITLE_MAX) {
		throw new PostError(`Keep the title under ${POST_TITLE_MAX} characters.`);
	}
	await checkSubject(input.profileId, input);
	const content = input.content?.trim() || null;

	const [post] = await db
		.insert(posts)
		.values({
			profile_id: input.profileId,
			title,
			slug: await freeSlug(input.profileId, title),
			summary: input.summary?.trim().slice(0, POST_SUMMARY_MAX) || null,
			content,
			language: normalizeLanguage(input.language),
			work_experience_id: input.work_experience_id ?? null,
			work_experience_project_id: input.work_experience_project_id ?? null,
			side_project_id: input.side_project_id ?? null,
			story_id: input.story_id ?? null
		})
		.returning();

	if (content) {
		await recordVersion(POST_VERSIONS, {
			entityId: post.id,
			content,
			source: input.source ?? 'manual_edit'
		});
	}
	await touchProfile(input.profileId, { printed: false });
	return post;
}

/**
 * Start a post from a STAR story: "Write a post from this story".
 *
 * The profile's Stories hold polished ones nobody outside sees, which makes one
 * the shortest path to a first post. The draft starts as the story itself,
 * in the applicant's own words, linked to the story and to the project the
 * story is about, so the portfolio lists the post with that project and the
 * AI editor reads the story as material for turning it into prose.
 */
export async function createPostFromStory(storyId: number, profileId: number): Promise<Post> {
	const story = await db.query.project_stories.findFirst({
		where: and(eq(project_stories.id, storyId), eq(project_stories.profile_id, profileId))
	});
	if (!story) throw new PostError('Story not found', 404);
	return createPost({
		profileId,
		title: story.title?.trim() || 'New post',
		content: serializeStarMarkdown(story) || null,
		source: 'manual_edit',
		story_id: story.id,
		work_experience_project_id: story.work_experience_project_id,
		side_project_id: story.side_project_id
	});
}

/** The details a post has beside its text. */
export interface PostDetails extends PostSubject {
	title?: string;
	slug?: string;
	summary?: string | null;
	canonical_url?: string | null;
	indexable?: boolean;
	featured?: boolean;
	language?: string | null;
}

/** Change a post's details. Each field is checked; absent fields are left alone. */
export async function updatePostDetails(
	postId: number,
	profileId: number,
	details: PostDetails
): Promise<Post> {
	const post = await findProfilePost(postId, profileId);
	if (!post) throw new PostError('Post not found', 404);

	const set: Partial<typeof posts.$inferInsert> = { date_updated: new Date() };

	if (details.title !== undefined) {
		const title = details.title.trim();
		if (!title) throw new PostError('Give the post a title.');
		if (title.length > POST_TITLE_MAX) {
			throw new PostError(`Keep the title under ${POST_TITLE_MAX} characters.`);
		}
		set.title = title;
	}
	if (details.slug !== undefined) {
		const slug = details.slug.trim().toLowerCase();
		if (!isValidSlug(slug)) {
			throw new PostError('Use lowercase letters, digits and hyphens for the address.');
		}
		if ((await freeSlug(profileId, slug, postId)) !== slug) {
			throw new PostError('Another post on this profile already has that address.');
		}
		set.slug = slug;
	}
	if (details.summary !== undefined) {
		const summary = details.summary?.trim() || null;
		if (summary && summary.length > POST_SUMMARY_MAX) {
			throw new PostError(`Keep the summary under ${POST_SUMMARY_MAX} characters.`);
		}
		set.summary = summary;
	}
	if (details.canonical_url !== undefined) {
		const raw = details.canonical_url?.trim() || null;
		if (raw) {
			const checked = checkPublicHttpUrl(raw);
			if (!checked.ok) throw new PostError(checked.reason);
			set.canonical_url = checked.url.toString();
		} else {
			set.canonical_url = null;
		}
	}
	if (details.indexable !== undefined) set.indexable = details.indexable;
	if (details.featured !== undefined) set.featured = details.featured;
	if (details.language !== undefined) set.language = normalizeLanguage(details.language);

	const subject: PostSubject = {};
	for (const key of [
		'work_experience_id',
		'work_experience_project_id',
		'side_project_id',
		'story_id'
	] as const) {
		if (details[key] !== undefined) {
			subject[key] = details[key] || null;
			set[key] = details[key] || null;
		}
	}
	await checkSubject(profileId, subject);

	const [updated] = await db.update(posts).set(set).where(eq(posts.id, postId)).returning();
	await touchProfile(profileId, { printed: false });
	return updated;
}

/**
 * Put a text on the post as the version in use, and on its trail.
 *
 * The one definition of "this is the post now", shared by the editor's save,
 * a "use this version" and the MCP verb that asks for the same.
 */
export async function setPostText(
	postId: number,
	profileId: number,
	content: string | null,
	opts: { record?: { source: VersionSource; previousContent?: string | null } } = {}
): Promise<void> {
	const post = await findProfilePost(postId, profileId);
	if (!post) throw new PostError('Post not found', 404);
	const text = content?.trim() || null;
	await ensureBaselineVersion(POST_VERSIONS, postId, post.content);
	await db
		.update(posts)
		.set({ content: text, date_updated: new Date() })
		.where(eq(posts.id, postId));
	if (opts.record && text) {
		await recordVersion(POST_VERSIONS, {
			entityId: postId,
			content: text,
			source: opts.record.source
		});
	}
	await touchProfile(profileId, { printed: false });
}

/**
 * Publish the post: it shows on the portfolio's blog from now on.
 *
 * The first publication stamps `published_at`, which orders the listing and
 * dates the feed entry; publishing again after an unpublish keeps the date it
 * first went out. A takedown reason is cleared, since publishing again is how
 * the owner answers one.
 */
export async function publishPost(postId: number, profileId: number): Promise<Post> {
	const post = await findProfilePost(postId, profileId);
	if (!post) throw new PostError('Post not found', 404);
	if (!post.content?.trim()) throw new PostError('Write the post before publishing it.');
	const [updated] = await db
		.update(posts)
		.set({
			status: 'published',
			published_at: post.published_at ?? new Date(),
			takedown_reason: null,
			takedown_at: null,
			date_updated: new Date()
		})
		.where(eq(posts.id, postId))
		.returning();
	await touchProfile(profileId, { printed: false });
	return updated;
}

/** Take the post off the site. The text and its history stay. */
export async function unpublishPost(postId: number, profileId: number): Promise<Post> {
	const post = await findProfilePost(postId, profileId);
	if (!post) throw new PostError('Post not found', 404);
	const [updated] = await db
		.update(posts)
		.set({ status: 'unpublished', date_updated: new Date() })
		.where(eq(posts.id, postId))
		.returning();
	await touchProfile(profileId, { printed: false });
	return updated;
}

/** Delete the post, its versions and its reports. */
export async function deletePost(postId: number, profileId: number): Promise<void> {
	const post = await findProfilePost(postId, profileId);
	if (!post) throw new PostError('Post not found', 404);
	await db.delete(posts).where(eq(posts.id, postId));
	await touchProfile(profileId, { printed: false });
}
