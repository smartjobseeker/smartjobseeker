/**
 * The path the gates in hooks.server.ts decide on.
 *
 * `event.url.pathname` is the path as it was sent. SvelteKit picks the route
 * from the DECODED path, so `/%61dmin/users` runs the same code as
 * `/admin/users` while a check on the raw path sees neither `/admin/` nor
 * `/api/` in it and lets the request through. Both gates were skipped that
 * way, with no session at all.
 *
 * The id of the route that matched says which code is about to run, however
 * the URL was spelled, so the gates read that: `/(app)/admin/(email)/emails`
 * becomes `/admin/emails`, with the layout groups dropped because they are not
 * part of any URL. A dynamic segment stays as written (`/api/contacts/[id]`),
 * which is fine for a prefix check.
 *
 * When nothing matched, no route code runs, and the raw path is returned so
 * an unknown `/api/…` path still gets the 401 it always got.
 */
export function gatedPath(routeId: string | null, pathname: string): string {
	if (routeId === null) return pathname;
	return routeId.replace(/\/\([^/]+\)/g, '') || '/';
}

export function isAdminPath(path: string): boolean {
	return path === '/admin' || path.startsWith('/admin/');
}

export function isApiPath(path: string): boolean {
	return path.startsWith('/api/');
}

/** The endpoints behind the admin pages. Each also checks for an admin itself. */
export function isAdminApiPath(path: string): boolean {
	return path === '/api/admin' || path.startsWith('/api/admin/');
}

/** The admin pages and their endpoints: what only an admin may ask for. */
export function isAdminArea(path: string): boolean {
	return isAdminPath(path) || isAdminApiPath(path);
}

/**
 * Whether the route is one of the app's signed-in pages, or an endpoint beside
 * them: anything in the `(app)` group.
 *
 * Read off the route id like the gates above, so it is the code about to run
 * that decides, not the spelling of the URL. The pages an account is sent to
 * when it is shut out (`/suspended`, `/deletion-pending`, `/signup/pending`)
 * are in the `(auth)` group, so they and their own forms stay open.
 */
export function isAppRoute(routeId: string | null): boolean {
	return routeId === '/(app)' || !!routeId?.startsWith('/(app)/');
}

/** Whether a method only reads. */
export function isRead(method: string): boolean {
	return ['GET', 'HEAD', 'OPTIONS'].includes(method.toUpperCase());
}

/**
 * The endpoints outside `/api/ai/` where a press of a button calls a model,
 * which share its rate limit (SEC-010). Left out are the ones the app itself
 * calls many times in a row: a list of pasted postings is read one request at a
 * time, and uploads have a quota of their own (`consumeUploadQuota`).
 */
export const MODEL_ROUTES = [
	'/api/ai',
	'/api/translations/auto',
	'/api/resume/reparse',
	'/api/jobs/[id]/match-explanation',
	'/api/project-suggestions',
	'/api/project-interview',
	'/api/project-repo/[kind]/[id]/import',
	'/api/project-sources/[kind]/[id]/from-record',
	'/api/profile/[id]/documents/[docId]/reparse'
];

/** Whether a request to this path may call a model, on the account's credits. */
export function callsModel(path: string, method: string): boolean {
	return !isRead(method) && MODEL_ROUTES.some((r) => path === r || path.startsWith(`${r}/`));
}
