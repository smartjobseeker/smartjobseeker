/**
 * The blog's RSS feed.
 *
 * Every published post, newest first, with a canonical link per item so a
 * reader that follows the feed lands on the address the post first appeared
 * at. Open to whoever may open the portfolio, which for a feed reader means a
 * published site: readers carry no share link or key. Noindex, like the
 * listing, unless one of its posts may be indexed.
 */

import { resolvePortfolioSite, siteSubjectLabels } from '#lib/server/profile/portfolio-site.ts';
import { pageProfile } from '#lib/server/profile/page-profile.ts';
import { listPublishedPosts } from '#lib/server/posts/public.ts';
import { robotsValue } from '#lib/server/posts/indexing.ts';
import { getBaseUrl } from '#lib/server/utils/export-url-builder.ts';
import type { RequestHandler } from './$types';

/** Escape text for an XML element or attribute. */
function xml(value: string): string {
	return value
		.replace(/&/g, '&amp;')
		.replace(/</g, '&lt;')
		.replace(/>/g, '&gt;')
		.replace(/"/g, '&quot;')
		.replace(/'/g, '&apos;');
}

export const GET: RequestHandler = async ({ params, url, locals, cookies }) => {
	const site = await resolvePortfolioSite({
		slug: params.slug,
		url,
		locals,
		cookies
	});
	const { profile, versionId } = site;
	const shown = pageProfile(profile, versionId);
	const name = (shown.name as string | null) || 'Blog';
	const slug = encodeURIComponent(profile.slug ?? params.slug);
	const base = getBaseUrl().replace(/\/+$/, '');
	const blogUrl = `${base}/p/${slug}/portfolio/blog`;

	const posts = await listPublishedPosts(profile.id, profile.user_id, siteSubjectLabels(site));
	const sitePublic = !!profile.public_portfolio_theme_id && !!profile.public_portfolio_version_id;
	const indexable =
		sitePublic && site.access.accessType !== 'token' && posts.some((p) => p.indexable);
	const language = posts.find((p) => p.language)?.language ?? null;

	const items = posts
		.map((p) => {
			const link = `${blogUrl}/${encodeURIComponent(p.slug)}`;
			return [
				'<item>',
				`<title>${xml(p.title)}</title>`,
				`<link>${xml(link)}</link>`,
				`<guid isPermaLink="true">${xml(link)}</guid>`,
				p.publishedAt ? `<pubDate>${new Date(p.publishedAt).toUTCString()}</pubDate>` : '',
				p.summary ? `<description>${xml(p.summary)}</description>` : '',
				'</item>'
			]
				.filter(Boolean)
				.join('');
		})
		.join('\n');

	const body = `<?xml version="1.0" encoding="UTF-8"?>
<rss version="2.0" xmlns:atom="http://www.w3.org/2005/Atom">
<channel>
<title>${xml(`${name}: blog`)}</title>
<link>${xml(blogUrl)}</link>
<atom:link href="${xml(`${blogUrl}/rss.xml`)}" rel="self" type="application/rss+xml"/>
<description>${xml(`Posts by ${name}`)}</description>
${language ? `<language>${xml(language)}</language>` : ''}
${items}
</channel>
</rss>
`;

	return new Response(body, {
		headers: {
			'Content-Type': 'application/rss+xml; charset=utf-8',
			'X-Robots-Tag': robotsValue(indexable),
			// Cacheable only as the public sees it; an owner's or a link's view of a
			// site not yet published must not be handed on by a shared cache.
			'Cache-Control':
				site.access.accessType === 'public' ? 'public, max-age=600' : 'private, no-store'
		}
	});
};
