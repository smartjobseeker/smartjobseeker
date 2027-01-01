import { json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { requireAuth } from '#lib/server/utils/api-helpers.ts';
import { DEMO_SHARE_REFUSED, isDemoAccount } from '#lib/server/utils/demo-account.ts';
import { deviceInviteRateLimiter } from '#lib/server/middleware/rate-limit.ts';
import { cancelDeviceInvite, createDeviceInvite } from '#lib/server/device-shares.ts';

/**
 * POST /api/device-shares/invite — Mint a single-use device-invite link.
 * Body: { apiKeyId: number }
 *
 * The recipient accepts at the returned URL, which makes them an accepted
 * contact and shares the device in one step — no prior contact request needed.
 */
export const POST: RequestHandler = async ({ request, locals, url }) => {
	const user = requireAuth(locals);
	if (isDemoAccount(user)) return json({ error: DEMO_SHARE_REFUSED }, { status: 403 });
	const body = await request.json();

	const apiKeyId = body.apiKeyId;
	if (!apiKeyId || typeof apiKeyId !== 'number') {
		return json({ error: 'apiKeyId is required' }, { status: 400 });
	}

	if (!(await deviceInviteRateLimiter.consumeKey(user.id))) {
		return json(
			{ error: 'You have made many invites today. Please try again tomorrow.' },
			{ status: 429 }
		);
	}

	const result = await createDeviceInvite(apiKeyId, user.id);
	if (!result.success) {
		return json({ error: result.error }, { status: 400 });
	}

	return json({
		token: result.token,
		url: `${url.origin}/invite/${result.token}`
	});
};

/**
 * DELETE /api/device-shares/invite — Take back an invite nobody has used yet.
 * Body: { id: string }, from the list on My Devices. The sender's own only.
 */
export const DELETE: RequestHandler = async ({ request, locals }) => {
	const user = requireAuth(locals);
	const { id } = await request.json();
	if (typeof id !== 'string') {
		return json({ error: 'id is required' }, { status: 400 });
	}
	if (!(await cancelDeviceInvite(id, user.id))) {
		return json({ error: 'That invite was used or has expired already.' }, { status: 404 });
	}
	return json({ success: true });
};
