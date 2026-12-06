/**
 * Whether this session is an administrator's: 204 when it is, 403 for any
 * other account. A request without a session never gets here; the hook
 * answers it with 401, as it does for every `/api` path.
 *
 * For a reverse proxy that guards a route the app does not serve itself. The
 * proxy asks here with the visitor's cookies before it forwards a request and
 * lets it through on a 2xx (Caddy calls this `forward_auth`). It reads the
 * session the hook already loaded and nothing else, so it costs nothing a
 * page load does not.
 *
 * An administrator who is viewing another account counts, as on the admin
 * pages (`requireAdmin`).
 */
import { error } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { requireAuth } from '#lib/server/utils/api-helpers.ts';

export const GET: RequestHandler = ({ locals }) => {
	const user = requireAuth(locals);
	const viewing = locals.adminUser as { is_admin?: boolean } | null;
	if (!(user as { is_admin?: boolean }).is_admin && !viewing?.is_admin) {
		error(403, 'Admin access required');
	}
	return new Response(null, { status: 204, headers: { 'cache-control': 'no-store' } });
};
