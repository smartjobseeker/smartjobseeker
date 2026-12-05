/**
 * Auth Guard Utilities
 *
 * Helper functions for protecting routes.
 */

import { redirect } from '@sveltejs/kit';
import type { RequestEvent } from '@sveltejs/kit';

// accountBlock lives in a module of its own, with no request types, because
// the worker reaches it too (through profile/access-control.ts) and is
// type-checked without the app's `App.Locals`.
import { accountBlock, type AccountState } from '#lib/server/auth/account-block.ts';

export {
	accountBlock,
	type AccountBlock,
	type AccountState
} from '#lib/server/auth/account-block.ts';

/**
 * Require authentication. Redirects to login if not authenticated, or to the
 * page that explains why the account cannot use the app (`accountBlock`).
 */
export function requireAuth(event: RequestEvent) {
	if (!event.locals.user) {
		const redirectTo = encodeURIComponent(event.url.pathname + event.url.search);
		redirect(302, `/login?redirect=${redirectTo}`);
	}
	const block = accountBlock(event.locals.user as AccountState, !!event.locals.adminUser);
	if (block) redirect(302, block.page);
	return event.locals.user;
}

/**
 * Require admin access. Redirects to /home if user is not an admin.
 */
export function requireAdmin(event: RequestEvent) {
	const user = requireAuth(event);
	if (
		!(user as { is_admin?: boolean }).is_admin &&
		!(event.locals.adminUser as { is_admin?: boolean } | null)?.is_admin
	) {
		redirect(302, '/home');
	}
	return user;
}

/**
 * Whether this viewer gets the staff-only detail layered onto an ordinary page —
 * the retrieval record under a generated draft, the scoring internals on a job.
 *
 * Not a guard: it never redirects, because the page belongs to the applicant
 * either way and only the extra detail is gated. `is_staff || is_admin` is the
 * line /jobs and /data/ai-changes already draw for exactly this.
 */
export function isStaffViewer(locals: App.Locals): boolean {
	const user = locals.user as { is_staff?: boolean; is_admin?: boolean } | null;
	const impersonating = locals.adminUser as { is_admin?: boolean } | null;
	return !!user?.is_staff || !!user?.is_admin || !!impersonating?.is_admin;
}

/**
 * Redirect if already authenticated. Use in login/signup pages.
 */
export function redirectIfAuthenticated(event: RequestEvent, to = '/') {
	if (event.locals.user) {
		redirect(302, to);
	}
}
