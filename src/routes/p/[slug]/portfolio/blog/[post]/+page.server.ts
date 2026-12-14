/**
 * One post on the portfolio's blog.
 *
 * Readable by anyone who may open the portfolio once it is published, and by
 * the owner as a preview before then. Whether search engines are told they may
 * index it is decided here, at request time, from the owner's switch and their
 * plan (server/posts/indexing.ts); its links carry `ugc`, and `nofollow` too
 * unless it may be indexed ($lib/utils/post-markdown.ts).
 *
 * The report form under every post posts to `?/report`. It is not under /api/,
 * so the session gate in hooks.server.ts does not apply: reporting is open to
 * anyone, which is why it is rate limited by address.
 */

import { error, fail } from '@sveltejs/kit';
import { findPublicPost } from '#lib/server/posts/public.ts';
import { robotsValue } from '#lib/server/posts/indexing.ts';
import { fileReport, ReportError } from '#lib/server/posts/reports.ts';
import { renderPostMarkdown } from '#lib/utils/post-markdown.ts';
import { postReportRateLimiter } from '#lib/server/middleware/rate-limit.ts';
import { resolvePortfolioSite } from '#lib/server/profile/portfolio-site.ts';
import { dbDirect as db } from '#lib/server/db/index.ts';
import { posts } from '#lib/server/db/schema.ts';
import { and, eq } from 'drizzle-orm';
import type { Actions, PageServerLoad } from './$types';
import { clientAddress } from '#lib/server/net/forwarded-address.ts';

export const load: PageServerLoad = async ({ parent, params, locals, setHeaders }) => {
	// The layout's load runs in this request before `parent()` returns, and
	// leaves whose blog this is on `locals` (see its comment).
	const { blog } = await parent();
	const blogOwner = locals.blogOwner;
	if (!blogOwner) throw error(500, 'The blog was not resolved');
	const post = await findPublicPost(blogOwner.profileId, blogOwner.userId, params.post, {
		owner: blog.owner,
		labels: blog.subjectLabels
	});
	if (!post) throw error(404, 'Not found');

	const indexable = post.indexable && blog.sitePublic && !blog.token && !post.preview;
	setHeaders({
		'X-Robots-Tag': robotsValue(indexable),
		// A preview is the owner's alone; a shared cache must never hand it on.
		...(post.preview ? { 'Cache-Control': 'private, no-store' } : {})
	});

	const ownUrl = `${blog.appUrl}/p/${encodeURIComponent(blog.slug)}/portfolio/blog/${encodeURIComponent(post.slug)}`;
	return {
		post: {
			...post,
			// Rendered here so the page ships HTML, not a markdown parser.
			html: renderPostMarkdown(post.content, { indexable })
		},
		robots: robotsValue(indexable),
		// The address the post first appeared at wins: a cross-post points home.
		canonicalUrl: post.canonicalUrl || ownUrl,
		ogImage: post.coverUrl ? `${blog.appUrl}${post.coverUrl}` : null
	};
};

export const actions: Actions = {
	report: async (event) => {
		const { request, params, url, locals, cookies } = event;
		// The visitor's address, not the socket's: behind the proxy that is the
		// proxy's own, one bucket for everybody (PRE-LAUNCH-REVIEW 2.28).
		if (!(await postReportRateLimiter.consumeKey(clientAddress(event) ?? 'unknown'))) {
			return fail(429, { reportError: 'Too many reports from here. Please try again later.' });
		}
		const form = await request.formData();
		// A field people cannot see: a form filled in by a bot fills it in.
		if (String(form.get('website') ?? '').trim()) return { reported: true };

		// Only someone who may read the post may report it: the same access the
		// page itself asks for, so a report cannot confirm that a post exists on
		// a site that is not published, or reach one by guessing its address.
		const site = await resolvePortfolioSite({
			slug: params.slug,
			url,
			locals,
			cookies
		});
		const post = await db.query.posts.findFirst({
			where: and(
				eq(posts.profile_id, site.profile.id),
				eq(posts.slug, params.post),
				eq(posts.status, 'published')
			),
			columns: { id: true }
		});
		if (!post) throw error(404, 'Not found');

		try {
			await fileReport({
				postId: post.id,
				reason: String(form.get('reason') ?? ''),
				email: String(form.get('email') ?? '')
			});
		} catch (e) {
			if (e instanceof ReportError) return fail(400, { reportError: e.message });
			throw e;
		}
		return { reported: true };
	}
};
