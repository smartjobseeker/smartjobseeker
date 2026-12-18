import { json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { requireAuth } from '#lib/server/utils/api-helpers.ts';
import { listContacts, sendContactRequest } from '#lib/server/contacts.ts';
import {
	contactRequestRateLimiter,
	createRateLimitResponse
} from '#lib/server/middleware/rate-limit.ts';

/**
 * GET /api/contacts — List all contacts for the current user
 */
export const GET: RequestHandler = async ({ locals }) => {
	const user = requireAuth(locals);
	const contacts = await listContacts(user.id);
	return json({ contacts });
};

/**
 * The least time a contact request takes to answer. A request to an address
 * with an account does a little more work than one to an address without,
 * and the difference would say which it was (lib/server/contacts.ts). Both
 * paths finish in well under this on a healthy database.
 */
const MIN_SEND_MS = 400;

/**
 * POST /api/contacts — Send a contact request
 * Body: { email: string }
 */
export const POST: RequestHandler = async ({ request, locals }) => {
	const user = requireAuth(locals);
	if (!(await contactRequestRateLimiter.consumeKey(user.id))) {
		return createRateLimitResponse(contactRequestRateLimiter.retryAfterSeconds());
	}
	const body = await request.json();

	const email = typeof body.email === 'string' ? body.email.trim().toLowerCase() : '';
	if (!email) {
		return json({ error: 'Email address is required' }, { status: 400 });
	}

	// Every outcome waits out the minimum, a failure included, and a failure
	// gets one answer whichever path it came from.
	const started = Date.now();
	let result: Awaited<ReturnType<typeof sendContactRequest>> | null = null;
	try {
		result = await sendContactRequest(user.id, email);
	} catch (err) {
		console.error('[contacts] Sending a contact request failed:', err);
	} finally {
		const wait = MIN_SEND_MS - (Date.now() - started);
		if (wait > 0) await new Promise((resolve) => setTimeout(resolve, wait));
	}

	if (!result) {
		return json({ error: 'Could not send the request. Try again later.' }, { status: 500 });
	}
	if (!result.success) {
		return json({ error: result.error }, { status: 400 });
	}

	return json({ contact: result.contact });
};
