import type { RequestHandler } from './$types';
import { siteIndexingOn, siteOrigin } from '#lib/server/site/indexing.ts';
import { robotsTxt } from '#lib/server/site/robots.ts';

export const GET: RequestHandler = async () => {
	return new Response(robotsTxt({ indexing: siteIndexingOn(), origin: siteOrigin() }), {
		headers: { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'max-age=3600' }
	});
};
