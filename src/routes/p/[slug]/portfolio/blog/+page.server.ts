/**
 * The blog's listing: every published post, newest first.
 *
 * Noindex unless at least one post on it may be indexed, so an account that
 * cannot index posts does not get an indexed page of links to them either
 * (planning/BLOG.md, Decisions).
 */

import { listPublishedPosts } from '#lib/server/posts/public.ts';
import { robotsValue } from '#lib/server/posts/indexing.ts';
import type { PageServerLoad } from './$types';

export const load: PageServerLoad = async ({ parent, setHeaders }) => {
	const { blog } = await parent();
	const posts = await listPublishedPosts(blog.profileId, blog.ownerUserId, blog.subjectLabels);
	const indexable = blog.sitePublic && !blog.token && posts.some((p) => p.indexable);
	setHeaders({ 'X-Robots-Tag': robotsValue(indexable) });
	return {
		posts,
		robots: robotsValue(indexable),
		canonicalUrl: `${blog.appUrl}/p/${encodeURIComponent(blog.slug)}/portfolio/blog`
	};
};
