/**
 * What `admin-guards.test.ts` must catch: a load, an action and an endpoint
 * that lean on something else to keep a non-admin out. `keep` is the action
 * that checks. Nothing imports this file.
 */
import { requireAdmin } from '#lib/server/auth/guards.ts';
import type { RequestEvent } from '@sveltejs/kit';

export const load = async () => ({ rows: [] });

export const actions = {
	keep: async (event: RequestEvent) => {
		requireAdmin(event);
	},
	remove: async () => ({ removed: true })
};

export const DELETE = async () => new Response(null, { status: 204 });
