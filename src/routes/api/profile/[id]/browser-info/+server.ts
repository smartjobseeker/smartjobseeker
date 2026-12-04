import { json, error } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { dbDirect as db } from '#lib/server/db/index.ts';
import { eq, and } from 'drizzle-orm';
import { profiles } from '#lib/server/db/schema.ts';
import { requireAuth, parseIntParam } from '#lib/server/utils/api-helpers.ts';
import { browserInfoSchema, parseBody } from '#lib/server/validation/api-schemas.ts';

/**
 * PUT /api/profile/[id]/browser-info
 *
 * Auto-capture or manually update browser fingerprint fields.
 * Only writes fields that are currently empty (won't overwrite manual overrides)
 * unless force=true is passed.
 */
export const PUT: RequestHandler = async ({ params, request, locals }) => {
	const user = requireAuth(locals);
	const profileId = parseIntParam(params.id, 'profile');

	const profile = await db.query.profiles.findFirst({
		where: and(eq(profiles.id, profileId), eq(profiles.user_id, user.id)),
		columns: {
			id: true,
			browser_language: true,
			browser_timezone: true
		}
	});

	if (!profile) {
		throw error(403, 'Access denied');
	}

	const body = parseBody(browserInfoSchema, await request.json());
	const force = body.force === true;

	const updateData: Record<string, string> = {};

	// browser_user_agent is intentionally not stored: the scraping browser sends its own UA
	if (body.browser_language && (force || !profile.browser_language)) {
		updateData.browser_language = String(body.browser_language).substring(0, 50);
	}
	if (body.browser_timezone && (force || !profile.browser_timezone)) {
		updateData.browser_timezone = String(body.browser_timezone).substring(0, 100);
	}

	// Not a change to the profile, so `date_updated` stays. That date says the
	// content changed: the matcher rebuilds its snapshot of the profile on it,
	// and a version made for a job reads it to say "your profile changed since
	// this was built". This write happens on the first sign-in from a browser,
	// and on a seeded or copied profile that is after its versions were made,
	// so every one of them said so.
	if (Object.keys(updateData).length > 0) {
		await db.update(profiles).set(updateData).where(eq(profiles.id, profileId));
	}

	return json({ success: true, updated: Object.keys(updateData) });
};
