/**
 * Auth Guard Utilities
 *
 * Helper functions for protecting routes.
 */

import { redirect } from '@sveltejs/kit';
import type { RequestEvent } from '@sveltejs/kit';

/** The account columns that can close the app to a signed-in account. */
export interface AccountState {
	is_approved?: boolean | null;
	deletion_requested_at?: Date | string | null;
	suspended_at?: Date | string | null;
}

/** Why a signed-in account may not use the app, and the page that says so. */
export interface AccountBlock {
	/** Where the person reads what is going on. */
	page: '/signup/pending' | '/deletion-pending' | '/suspended';
	/** The same, for a caller that reads JSON. */
	message: string;
}

/**
 * Whether a signed-in account is shut out of the app, and why.
 *
 * One answer for every door: the pages (`requireAuth`), `/api/*` and the form
 * actions (both in hooks.server.ts), and MCP keys (`mcp/keys.ts`). They used
 * to be three copies of these checks, and the doors without a copy stayed
 * open: a page's load ran the checks, but a form action runs before any load,
 * so a suspended account could still post every form in the app.
 *
 * - Not approved yet: the signup is waiting for an admin.
 * - A pending erasure revokes access to the data without revoking the ability
 *   to sign in and see what is happening. The alternative is a login that
 *   fails for no stated reason, on the one request where the reason matters
 *   most.
 * - A suspension has the same shape: signing in still works, so the person
 *   can read why, and nothing else does.
 *
 * `impersonating` is an admin looking at the account, who keeps their view so
 * a restore or a suspension can be checked.
 */
export function accountBlock(
	user: AccountState | null | undefined,
	impersonating: boolean
): AccountBlock | null {
	if (!user || impersonating) return null;
	if (!user.is_approved) return { page: '/signup/pending', message: 'Account pending approval' };
	if (user.deletion_requested_at) {
		return { page: '/deletion-pending', message: 'Account scheduled for deletion' };
	}
	if (user.suspended_at) return { page: '/suspended', message: 'Account suspended' };
	return null;
}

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
