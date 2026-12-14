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
 * Whether a request writes under the app's signed-in pages: a form action or
 * an endpoint in the `(app)` group, with a method that is not a read.
 *
 * Read off the route id like the gates above, so it is the code about to run
 * that decides, not the spelling of the URL. The pages an account is sent to
 * when it is shut out (`/suspended`, `/deletion-pending`, `/signup/pending`)
 * are in the `(auth)` group, so their own forms stay open.
 */
export function isAppWrite(routeId: string | null, method: string): boolean {
	if (!routeId || !(routeId === '/(app)' || routeId.startsWith('/(app)/'))) return false;
	return !['GET', 'HEAD', 'OPTIONS'].includes(method.toUpperCase());
}
