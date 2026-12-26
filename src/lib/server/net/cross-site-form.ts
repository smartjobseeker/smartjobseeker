/**
 * Whether a request is a form another site could have made a browser send.
 *
 * SvelteKit has this check, and it runs before any code of ours with no way to
 * leave out a route. The OAuth token endpoint cannot pass it: the standard has
 * apps post a form there, from a server that sends no `Origin`, and SvelteKit
 * answers 403. So `vite.config.ts` turns SvelteKit's off, and the request hook
 * makes the same check first thing, for every route but the ones listed here.
 *
 * The rule is SvelteKit's own (`runtime/server/csrf.js`, 3.6): a method that
 * writes, a body a browser sends to another site without asking first, and an
 * `Origin` that is not ours. No content type counts as one of those bodies.
 */

const WRITES = new Set(['POST', 'PUT', 'PATCH', 'DELETE']);

const SENT_WITHOUT_ASKING = new Set([
	'application/x-www-form-urlencoded',
	'multipart/form-data',
	'text/plain',
	'text/ping',
	'application/x-sveltekit-formdata'
]);

/**
 * Routes that take a form from anywhere. Only ones that never look at who is
 * signed in: what is in the body is all they go on, so there is no session for
 * another site to borrow.
 */
export const FORMS_FROM_ANYWHERE: readonly string[] = ['/api/oauth/token', '/api/oauth/revoke'];

export function isCrossSiteForm(
	request: Request,
	ownOrigin: string,
	routeId: string | null
): boolean {
	if (!WRITES.has(request.method)) return false;
	const type = request.headers.get('content-type')?.split(';', 1)[0].trim().toLowerCase();
	if (type && !SENT_WITHOUT_ASKING.has(type)) return false;
	if (request.headers.get('origin') === ownOrigin) return false;
	return !(routeId !== null && FORMS_FROM_ANYWHERE.includes(routeId));
}
