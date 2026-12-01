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
	indexable: boolean;
}

const SUBJECT_COLUMNS = {
	work_experience: { columns: { position: true, name: true } },
	work_experience_project: { columns: { name: true } },
	side_project: { columns: { name: true } }
} as const;

type SubjectRow = {
	work_experience: { position: string; name: string } | null;
	work_experience_project: { name: string | null } | null;
	side_project: { name: string | null } | null;
};

/**
 * The subject as a reader sees it. A story is left out on purpose: it is
 * interview prep, private, and its title is not the applicant's to publish.
 */
function subjectLabel(row: SubjectRow): string | null {
	return (
		row.work_experience_project?.name ||
		row.side_project?.name ||
		(row.work_experience
			? [row.work_experience.position, row.work_experience.name].filter(Boolean).join(' at ')
			: null) ||
		null
	);
}

function teaser(row: typeof posts.$inferSelect & SubjectRow, planAllows: boolean): PostTeaser {
	return {
		id: row.id,
		title: row.title,
		slug: row.slug,
		summary: row.summary?.trim() || plainExcerpt(row.content ?? ''),
		publishedAt: row.published_at,
		featured: row.featured,
		coverUrl: renditionUrl(row.cover_id),
		language: row.language,
		subject: subjectLabel(row),
		indexable: postIsIndexable(row, planAllows)
	};
}

/** Every published post on the profile, newest first. */
export async function listPublishedPosts(
	profileId: number,
	ownerUserId: string | null
): Promise<PostTeaser[]> {
	const [rows, planAllows] = await Promise.all([
		db.query.posts.findMany({
			where: and(eq(posts.profile_id, profileId), eq(posts.status, 'published')),
			orderBy: desc(posts.published_at),
			with: SUBJECT_COLUMNS
		}),
		planAllowsIndexing(ownerUserId)
	]);
	return rows.map((r) => teaser(r, planAllows));
}

/** The portfolio home's Writing section: featured posts first, then the latest. */
export async function blogTeasers(
	profileId: number,
	ownerUserId: string | null,
	limit = 3
): Promise<PostTeaser[]> {
	const all = await listPublishedPosts(profileId, ownerUserId);
	const featured = all.filter((p) => p.featured);
	const rest = all.filter((p) => !p.featured);
	return [...featured, ...rest].slice(0, limit);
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
	opts: { owner: boolean }
): Promise<PublicPost | null> {
	const row = await db.query.posts.findFirst({
		where: and(eq(posts.profile_id, profileId), eq(posts.slug, slug)),
		with: SUBJECT_COLUMNS
	});
	if (!row) return null;
	const published = row.status === 'published';
	if (!published && !opts.owner) return null;
	const planAllows = await planAllowsIndexing(ownerUserId);
	return {
		...teaser(row, planAllows),
		content: row.content ?? '',
		canonicalUrl: row.canonical_url,
		status: row.status,
		preview: !published,
		dateUpdated: row.date_updated
	};
}
