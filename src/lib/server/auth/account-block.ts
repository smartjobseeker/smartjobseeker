/**
 * Whether a signed-in account is shut out of the app.
 *
 * On its own, away from the route guards in guards.ts, because it is asked
 * outside a request as well: an MCP key and a public page both ask it of the
 * account behind them, and the worker's type check reads every module the
 * worker can reach, without SvelteKit's request types.
 */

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
 * actions and downloads under the pages (both in hooks.server.ts), and MCP keys (`mcp/keys.ts`). They used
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
