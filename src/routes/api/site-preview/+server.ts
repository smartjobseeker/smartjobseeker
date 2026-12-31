import { error, json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { sitePreviewRateLimiter } from '#lib/server/middleware/rate-limit.ts';
import { fetchSitePreview } from '#lib/server/net/site-preview.ts';
import { requireAuth } from '#lib/server/utils/api-helpers.ts';
import { isDemoAccount } from '#lib/server/utils/demo-account.ts';

/**
 * POST /api/site-preview { address }
 *
 * The name and description of a site somebody is about to add, or null when it
 * can't be read. A POST, so the address stays out of the access log.
 */
export const POST: RequestHandler = async ({ request, locals }) => {
	const user = requireAuth(locals);
	if (isDemoAccount(user)) error(403, 'Not in the demo');

	const body = (await request.json().catch(() => null)) as { address?: unknown } | null;
	const address = body?.address;
	if (typeof address !== 'string' || address.length > 2000) error(400, 'An address is needed');
	if (!(await sitePreviewRateLimiter.consumeKey(user.id))) error(429, 'Too many requests');

	return json({ preview: await fetchSitePreview(address) });
};
