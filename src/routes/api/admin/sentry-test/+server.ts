/**
 * Admin: make the app report one error, to see that error reporting works.
 *
 * POST throws an error nobody handles, which takes the same way to the
 * tracker as a real one: SvelteKit hands it to `handleError` in
 * hooks.server.ts, which reports it and answers 500. Nothing else happens.
 *
 * Run it from a signed-in admin's browser console:
 *
 *     fetch('/api/admin/sentry-test', { method: 'POST' })
 *
 * then look for "Sentry test from the app" in the tracker, under this box's
 * environment. A POST, so a link or a prefetch cannot fire it, and admin-only,
 * so nobody else can spend the tracker's quota with it. With no DSN set the
 * error is only logged.
 */

import { error } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { requireAuth } from '#lib/server/utils/api-helpers.ts';

export const POST: RequestHandler = async ({ locals }) => {
	const user = requireAuth(locals);
	if (!(user as { is_admin?: boolean }).is_admin) {
		throw error(403, 'Admin access required');
	}

	throw new Error(`Sentry test from the app, asked for at ${new Date().toISOString()}`);
};
