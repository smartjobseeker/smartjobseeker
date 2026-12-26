/**
 * Shared API route helpers for auth and ID parsing
 */

import { error } from '@sveltejs/kit';
import { dbDirect as db } from '#lib/server/db/index.ts';
import { eq, and } from 'drizzle-orm';
import { profiles } from '#lib/server/db/schema.ts';
import { isStaffViewer } from '#lib/server/auth/guards.ts';

/**
 * Require authenticated user from locals, or throw 401.
 */
export function requireAuth(locals: App.Locals): App.Locals['user'] & {} {
	const user = locals.user;
	if (!user) {
		error(401, 'Not authenticated');
	}
	return user;
}

/**
 * Refuse a demo account anything that drives the live browser, or throw 403.
 *
 * A demo runs on a device it does not own, in a browser that is signed in to
 * somebody's job-site accounts. It may watch (the screencast); it may not
 * click, type or steer. The page hides those controls, and the live-view
 * token was the only endpoint that also refused: raw input, typed text and
 * "go to this URL" took the same control by another door. Every endpoint
 * that acts on the browser calls this.
 */
export function refuseDemoBrowserControl(user: object): void {
	if ((user as { is_demo?: boolean }).is_demo) {
		error(403, "Interactive control isn't available in demo mode");
	}
}

export const DEMO_ADDRESS_REFUSED =
	"A demo can't use a site or a web address of its own. Pick a site from the list.";

/**
 * Whether this is a demo account, which may not say what address an import
 * opens: the same browser as above goes there, signed in as its owner, and the
 * demo watches. Checking the host would not help, since the job sites are where
 * the owner is signed in. So a demo keeps the addresses it was given and the
 * ones of the published sites, and everything that stores one asks this.
 */
export function isDemoAccount(user: object): boolean {
	return !!(user as { is_demo?: boolean | null }).is_demo;
}

/**
 * Require a staff (or admin) viewer, or throw 403.
 *
 * The API-side twin of `requireAdmin` in auth/guards.ts, for the endpoints
 * behind a staff-only control: it asks `isStaffViewer`, the same predicate the
 * page uses to decide whether to render the button, so the door and the button
 * cannot drift apart. They had — /jobs/[id] shows its Rescrape tool to staff
 * while the endpoint behind it asked only for a session, which let any signed-in
 * caller drive the scraper against any job id.
 *
 * Throws rather than redirecting, because these are reached by `fetch`, and a
 * 302 to /home comes back as a 200 with a page in it.
 */
export function requireStaff(locals: App.Locals): App.Locals['user'] & {} {
	const user = requireAuth(locals);
	if (!isStaffViewer(locals)) {
		error(403, 'Staff access required');
	}
	return user;
}

/** The largest value an `integer` column holds. */
const MAX_INTEGER = 2_147_483_647;

/**
 * Parse an id from a route param, or throw 400. Digits only, and no more than an
 * id column can hold: Postgres refuses a larger one, which came out as a 500.
 */
export function parseIntParam(value: string, label: string): number {
	const parsed = /^\d+$/.test(value) ? Number(value) : NaN;
	if (!(parsed <= MAX_INTEGER)) {
		error(400, `Invalid ${label} ID`);
	}
	return parsed;
}

/**
 * Read a JSON body of at most `maxBytes`: 413 for a larger one, 400 for one that
 * is not JSON. `request.json()` reads whatever the server lets in, which is sized
 * for file uploads (`BODY_SIZE_LIMIT`), before a schema can say it is too long.
 */
export async function readJson(request: Request, maxBytes: number): Promise<unknown> {
	const tooLarge = () => error(413, 'That is too large to save');
	if (Number(request.headers.get('content-length')) > maxBytes) tooLarge();

	// Counted as well: a chunked body names no length.
	const decoder = new TextDecoder();
	let text = '';
	let read = 0;
	const reader = request.body?.getReader();
	for (let part = await reader?.read(); part && !part.done; part = await reader?.read()) {
		read += part.value.byteLength;
		if (read > maxBytes) tooLarge();
		text += decoder.decode(part.value, { stream: true });
	}
	try {
		return JSON.parse(text + decoder.decode());
	} catch {
		error(400, 'The request is not valid JSON');
	}
}

/**
 * Verify that a profile belongs to the given user, or throw 403.
 */
export async function requireProfileAccess(profileId: number, userId: string): Promise<void> {
	const profile = await db.query.profiles.findFirst({
		where: and(eq(profiles.id, profileId), eq(profiles.user_id, userId)),
		columns: { id: true }
	});
	if (!profile) {
		error(403, 'Not authorized');
	}
}
