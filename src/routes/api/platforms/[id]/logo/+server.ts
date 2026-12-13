import { error } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { dbDirect as db } from '#lib/server/db/index.ts';
import { eq } from 'drizzle-orm';
import { job_platforms, search_tasks } from '#lib/server/db/schema.ts';
import { requireAuth, parseIntParam } from '#lib/server/utils/api-helpers.ts';
import { getPlatformLogo, platformHostname } from '#lib/server/platform-logo.ts';

/**
 * GET /api/platforms/[id]/logo
 *
 * The site's small logo, served from our origin so the visitor's browser never
 * calls Google for it (see `platform-logo.ts`). 404 when there is none; the
 * page shows a globe instead.
 *
 * Who may ask mirrors who sees the platform in the add-task form: a published
 * site, one the user added, or one a task of theirs points at. Staff see all.
 * A draft site someone else added is theirs, and its hostname is not ours to
 * hand to another account.
 */
export const GET: RequestHandler = async ({ params, locals }) => {
	const user = requireAuth(locals);
	const platformId = parseIntParam(params.id, 'platform');

	const platform = await db.query.job_platforms.findFirst({
		where: eq(job_platforms.id, platformId),
		columns: { url: true, status: true, created_by_user_id: true }
	});
	if (!platform) throw error(404, 'Platform not found');

	const isStaff =
		(user as { is_staff?: boolean }).is_staff || (user as { is_admin?: boolean }).is_admin || false;
	const visible =
		isStaff ||
		platform.status === 'published' ||
		platform.created_by_user_id === user.id ||
		(
			await db.query.search_tasks.findMany({
				where: eq(search_tasks.platform_id, platformId),
				columns: { id: true },
				with: { profile: { columns: { user_id: true } } }
			})
		).some((t) => t.profile?.user_id === user.id);
	if (!visible) throw error(404, 'Platform not found');

	const hostname = platformHostname(platform.url);
	const logo = hostname ? await getPlatformLogo(hostname) : null;
	if (!logo) throw error(404, 'No logo for this site');

	return new Response(logo.body as BodyInit, {
		headers: {
			'Content-Type': logo.contentType,
			'Cache-Control': 'private, max-age=604800',
			'X-Content-Type-Options': 'nosniff'
		}
	});
};
