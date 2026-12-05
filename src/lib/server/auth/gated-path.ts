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
