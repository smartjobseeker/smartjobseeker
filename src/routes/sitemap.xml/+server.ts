import { error } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { siteIndexingOn, siteOrigin } from '#lib/server/site/indexing.ts';
import { sitemapXml } from '#lib/server/site/robots.ts';
import { sitemapPaths } from '#lib/site/pages.ts';

/**
 * The public site's pages, for search engines. Only on a deployment that
 * wants to be indexed and knows its own origin; anywhere else there is no
 * sitemap, which is the honest answer for a box that asks not to be listed.
 */
export const GET: RequestHandler = async () => {
	const origin = siteOrigin();
	if (!siteIndexingOn() || !origin) error(404, 'Not found');
	return new Response(sitemapXml(origin, sitemapPaths()), {
		headers: { 'Content-Type': 'application/xml; charset=utf-8', 'Cache-Control': 'max-age=3600' }
	});
};
