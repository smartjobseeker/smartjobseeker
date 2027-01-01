import { error } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { requireAuth } from '#lib/server/utils/api-helpers.ts';
import { profileHost } from '#lib/other-profiles.ts';
import { getPlatformLogo } from '#lib/server/platform-logo.ts';
import { siteLogoRateLimiter } from '#lib/server/middleware/rate-limit.ts';

/**
 * GET /api/site-logo/<host>
 *
 * The small logo of a site the applicant has a profile on, served from our
 * origin so their browser never calls Google for it, and never fetched from the
 * site itself (see `platform-logo.ts`). 404 when there is none; the editor
 * shows a globe instead. Signed-in users only: nothing public shows these.
 */
export const GET: RequestHandler = async ({ params, locals }) => {
	const user = requireAuth(locals);

	// A host and nothing more, with a name in it: an address like 10.0.0.1 has
	// no logo and is nothing to tell Google about.
	const host = profileHost(params.host);
	if (!host || params.host.toLowerCase() !== host || !/\.[a-z][a-z0-9-]+$/.test(host)) {
		error(404, 'No logo for this site');
	}

	if (!(await siteLogoRateLimiter.consumeKey(user.id))) {
		error(429, 'Too many logos asked for. Please try again later.');
	}

	const logo = await getPlatformLogo(host);
	if (!logo) error(404, 'No logo for this site');

	return new Response(logo.body as BodyInit, {
		headers: {
			'Content-Type': logo.contentType,
			'Cache-Control': 'private, max-age=604800',
			'X-Content-Type-Options': 'nosniff'
		}
	});
};
