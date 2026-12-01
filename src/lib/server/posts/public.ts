/**
 * Posts as the public site reads them: the blog listing, one post, the feed
 * and the portfolio home's Writing section.
 *
 * Only `published` posts leave this module for a visitor. The owner may open a
 * draft at its public address to see it as a reader will (the editor's
 * "Preview as a reader"); that page says it is a preview and is never indexed.
 */

import { and, desc, eq } from 'drizzle-orm';
import { dbDirect as db } from '#lib/server/db/index.ts';
import { posts } from '#lib/server/db/schema.ts';
import { renditionUrl } from '#lib/media-library.ts';
import { plainExcerpt } from '#lib/utils/post-markdown.ts';
import { planAllowsIndexing, postIsIndexable } from './indexing';
import { labelFor, subjectKeyFor, type SubjectLabels } from './subject-labels';

/** A post as a listing, the feed and the home page show it. */
export interface PostTeaser {
	id: number;
	title: string;
	slug: string;
	/** The summary, or the opening of the post when it has none. */
	summary: string;
	publishedAt: Date | null;
	featured: boolean;
	coverUrl: string | null;
	language: string | null;
	/** What it is about, named, when it names something. */
	subject: string | null;
	/** The same subject as a key (`role_project:<id>`), for the section that shows it. */
	subjectKey: string | null;
	indexable: boolean;
}

function teaser(
	row: typeof posts.$inferSelect,
	planAllows: boolean,
	labels: SubjectLabels
): PostTeaser {
	return {
		id: row.id,
		title: row.title,
		slug: row.slug,
		summary: row.summary?.trim() || plainExcerpt(row.content ?? ''),
		publishedAt: row.published_at,
		featured: row.featured,
		coverUrl: renditionUrl(row.cover_id),
		language: row.language,
		subject: labelFor(row, labels),
		subjectKey: subjectKeyFor(row, labels),
		indexable: postIsIndexable(row, planAllows)
	};
}

/** Every published post on the profile, newest first. */
export async function listPublishedPosts(
	profileId: number,
	ownerUserId: string | null,
	labels: SubjectLabels
): Promise<PostTeaser[]> {
	const [rows, planAllows] = await Promise.all([
		db.query.posts.findMany({
			where: and(eq(posts.profile_id, profileId), eq(posts.status, 'published')),
			orderBy: desc(posts.published_at)
		}),
		planAllowsIndexing(ownerUserId)
	]);
	return rows.map((r) => teaser(r, planAllows, labels));
}

/** The portfolio home's Writing section: featured posts first, then the latest. Pure. */
export function pickTeasers(all: PostTeaser[], limit = 3): PostTeaser[] {
	const featured = all.filter((p) => p.featured);
	const rest = all.filter((p) => !p.featured);
	return [...featured, ...rest].slice(0, limit);
}

export async function blogTeasers(
	profileId: number,
	ownerUserId: string | null,
	labels: SubjectLabels,
	limit = 3
): Promise<PostTeaser[]> {
	return pickTeasers(await listPublishedPosts(profileId, ownerUserId, labels), limit);
}

/** A post as a project's section links it: just enough for the link. */
export interface PostLink {
	title: string;
	slug: string;
	language: string | null;
}

/**
 * The published posts about each project the site shows, newest first, keyed
 * as `subjectKey` is. Roles are left out: the plan lists posts under a
 * project's section, and a role's are on the blog. Pure.
 */
export function postsByProject(all: PostTeaser[]): Record<string, PostLink[]> {
	const grouped: Record<string, PostLink[]> = {};
	for (const post of all) {
		const key = post.subjectKey;
		if (!key || key.startsWith('role:')) continue;
		(grouped[key] ??= []).push({ title: post.title, slug: post.slug, language: post.language });
	}
	return grouped;
}

/** One post at its public address. */
export interface PublicPost extends PostTeaser {
	content: string;
	canonicalUrl: string | null;
	status: string;
	/** Shown to the owner only: the page is a preview of a post not yet public. */
	preview: boolean;
	dateUpdated: Date | null;
}

/**
 * The post at this address, if the viewer may read it: anyone when it is
 * published, the owner always. Null otherwise, which the page turns into 404,
 * so an unpublished post cannot be told apart from one that never existed.
 */
export async function findPublicPost(
	profileId: number,
	ownerUserId: string | null,
	slug: string,
	opts: { owner: boolean; labels: SubjectLabels }
): Promise<PublicPost | null> {
	const row = await db.query.posts.findFirst({
		where: and(eq(posts.profile_id, profileId), eq(posts.slug, slug))
	});
	if (!row) return null;
	const published = row.status === 'published';
	if (!published && !opts.owner) return null;
	const planAllows = await planAllowsIndexing(ownerUserId);
	return {
		...teaser(row, planAllows, opts.labels),
		content: row.content ?? '',
		canonicalUrl: row.canonical_url,
		status: row.status,
		preview: !published,
		dateUpdated: row.date_updated
	};
}
