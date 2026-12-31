import { json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { previewCounts } from '#lib/server/import-tasks/search-preview.ts';
import {
	createRateLimitResponse,
	searchPreviewRateLimiter
} from '#lib/server/middleware/rate-limit.ts';
import { sitesOffered } from '#lib/server/import-tasks/sites-offered.ts';
import { parseIntParam, requireAuth, requireProfileAccess } from '#lib/server/utils/api-helpers.ts';

/** As much as the search field of the add form takes. */
const KEYWORDS_MAX = 200;

/**
 * GET /api/profile/[id]/search-preview?keywords=
 *
 * How many jobs a new import task with these keywords would find, on the job
 * sites whose jobs are stored here.
 *
 * Response: { counts: { [platformId]: { jobs, thisWeek } } }
 */
export const GET: RequestHandler = async ({ params, url, locals }) => {
	const user = requireAuth(locals);
	const profileId = parseIntParam(params.id, 'profile');
	await requireProfileAccess(profileId, user.id);
	if (!(await searchPreviewRateLimiter.consumeKey(user.id))) {
		return createRateLimitResponse(searchPreviewRateLimiter.retryAfterSeconds());
	}

	const keywords = (url.searchParams.get('keywords') ?? '').trim().slice(0, KEYWORDS_MAX);
	const feeds = (await sitesOffered(user.id, profileId)).filter(
		(site) => site.fetch_mode === 'feed'
	);
	const counts = await previewCounts(
		profileId,
		keywords || null,
		feeds.map((site) => site.key)
	);
	return json({ counts: Object.fromEntries(feeds.map((site) => [site.id, counts.get(site.key)])) });
};
