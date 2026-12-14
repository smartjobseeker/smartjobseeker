/**
 * The record of admin access, read off a request. What a row is and why it is
 * written first is in ./log.ts.
 */

import { error, json, type RequestEvent } from '@sveltejs/kit';
import { eq } from 'drizzle-orm';
import { isAdminArea } from '#lib/server/auth/gated-path.ts';
import { dbDirect as db } from '#lib/server/db/index.ts';
import { user_feedback } from '#lib/server/db/schema.ts';
import { accountMaySeeJob } from '#lib/server/jobs/job-access.ts';
import { requestAddress } from '#lib/server/net/forwarded-address.ts';
import { recordableQuery, writeAdminAccess, type AdminAccessEntry } from './log.ts';

type AccessEvent = Pick<
	RequestEvent,
	'locals' | 'request' | 'url' | 'route' | 'params' | 'getClientAddress'
>;

/**
 * Where the request came from, as far as it can be told: the address the
 * proxy reported, which is the visitor's, and not the socket's, which behind
 * a proxy is the proxy's own for everyone (net/forwarded-address).
 */
function origin(event: Pick<RequestEvent, 'request' | 'getClientAddress'>) {
	let socketAddress: string | null = null;
	try {
		socketAddress = event.getClientAddress();
	} catch {
		// No address to read (a prerender, a test). The row is still worth having.
	}
	return {
		ipAddress: requestAddress(event.request.headers, socketAddress),
		userAgent: event.request.headers.get('user-agent')
	};
}

/**
 * The account an admin route is about, when its path says so.
 *
 * Only the route whose parameter IS an account. A file id or a ticket number
 * stays in the path, and whose it is can be looked up for as long as it
 * exists; working that out here would cost a query on every admin request.
 */
function namedAccount(routeId: string, params: Partial<Record<string, string>>): string | null {
	if (routeId === '/(app)/admin/users/[id]') return params.id ?? null;
	return null;
}

/**
 * The row this request leaves in the record, or null when it is not one made
 * with admin rights.
 *
 * Called by the hook once the gates have let the request through, with the
 * path they decided on (`gatedPath`). Two cases leave a row:
 *
 * - any request while an account is open as its user, whatever it asks for;
 * - a request to the admin pages or the admin API by an admin.
 *
 * An admin's ordinary use of their own account leaves none, and neither does
 * a path no route answers, since no code runs for it.
 */
export function adminAccessEntry(event: AccessEvent, gated: string): AdminAccessEntry | null {
	const routeId = event.route.id;
	if (routeId === null) return null;

	const { user, adminUser } = event.locals;
	const inAdminArea = isAdminArea(gated);
	const asAdmin = !!(user as { is_admin?: boolean } | null)?.is_admin;
	if (!user || (!adminUser && !(inAdminArea && asAdmin))) return null;

	const { query, action } = recordableQuery(event.url.searchParams);
	return {
		kind: inAdminArea ? 'admin' : 'as_user',
		adminUserId: (adminUser ?? user).id,
		// On an admin page the account is the one the page is about. Anywhere
		// else an open account is the one being looked at.
		targetUserId: inAdminArea ? namedAccount(routeId, event.params) : user.id,
		method: event.request.method.toUpperCase(),
		route: routeId,
		path: event.url.pathname,
		query,
		action,
		subject: null,
		...origin(event)
	};
}

/** What a request opens with staff rights. */
interface StaffOpening {
	/** `job:123`, `ticket:45`. */
	subject: string;
	/** Whose it is, where that is known. */
	targetUserId?: string | null;
}

interface StaffReach {
	/** The route ids covered: each id itself and every route under it. */
	routes: string[];
	/**
	 * What this request opens that is not the viewer's own, or null when it
	 * stays within their own data.
	 */
	opens: (
		event: AccessEvent,
		viewer: { id: string; is_staff?: boolean; is_admin?: boolean }
	) => Promise<StaffOpening | null>;
}

/**
 * A route parameter that is a number written the plain way, or null.
 *
 * The handlers behind these routes each read the parameter their own way
 * (`parseInt`, with and without a radix), and those take `123abc` for 123 and
 * `0x7b` for 123 too. A stricter reading here would call such a path "not a
 * number" and leave no row, while the handler went on to open job 123. So
 * only plain digits are looked up, and anything else is written down as it
 * was sent (`unreadSubject`): the record errs towards one row too many.
 */
function plainId(raw: string | undefined): number | null {
	if (!raw || !/^\d{1,15}$/.test(raw)) return null;
	return Number(raw);
}

/** The subject for a parameter that was not a plain number: `job:?123abc`. */
function unreadSubject(type: string, raw: string | undefined): string {
	return `${type}:?${(raw ?? '').replace(/[^\w.:-]/g, '_').slice(0, 40)}`;
}

/**
 * The routes outside the admin area where staff rights reach what is not the
 * viewer's own, for the ones with too many handlers to say so one by one: a
 * job's page has a dozen actions, and every one of them works on any job for
 * staff.
 *
 * A route where one branch does it calls `recordStaffAccess` there instead.
 * `staff-reach.test.ts` reads the route files and fails when one of them
 * asks for a staff or admin flag and is in neither place.
 */
export const STAFF_REACH: StaffReach[] = [
	{
		// Staff may open and change any job (`isStaffViewer` in the page and in
		// the endpoints under it). A job the account holds is its own.
		routes: ['/(app)/jobs/[id]', '/api/jobs/[id]'],
		opens: async (event, viewer) => {
			const jobId = plainId(event.params.id);
			if (jobId === null) return { subject: unreadSubject('job', event.params.id) };
			if (await accountMaySeeJob(jobId, viewer.id)) return null;
			return { subject: `job:${jobId}` };
		}
	},
	{
		// An admin may read and answer any support ticket and fetch its files.
		routes: ['/api/feedback/[id]'],
		opens: async (event, viewer) => {
			if (!viewer.is_admin) return null;
			const ticketId = plainId(event.params.id);
			if (ticketId === null) return { subject: unreadSubject('ticket', event.params.id) };
			const ticket = await db.query.user_feedback.findFirst({
				where: eq(user_feedback.id, ticketId),
				columns: { user_id: true, account_user_id: true }
			});
			if (!ticket || ticket.user_id === viewer.id) return null;
			return {
				subject: `ticket:${ticketId}`,
				targetUserId: ticket.user_id ?? ticket.account_user_id ?? null
			};
		}
	}
];

/** Whether the table above covers this route. For the test that holds routes to it. */
export function staffReachCovers(routeId: string): boolean {
	return STAFF_REACH.some((reach) =>
		reach.routes.some((covered) => routeId === covered || routeId.startsWith(`${covered}/`))
	);
}

function staffEntry(
	event: Pick<RequestEvent, 'request' | 'url' | 'route' | 'getClientAddress'>,
	viewerId: string,
	opening: StaffOpening
): AdminAccessEntry {
	const { query, action } = recordableQuery(event.url.searchParams);
	return {
		kind: 'staff',
		adminUserId: viewerId,
		targetUserId: opening.targetUserId ?? null,
		method: event.request.method.toUpperCase(),
		route: event.route.id,
		path: event.url.pathname,
		query,
		action,
		subject: opening.subject,
		...origin(event)
	};
}

/**
 * The row for staff rights reaching beyond the viewer's own data on one of the
 * routes in `STAFF_REACH`, or null. Called by the hook next to
 * `adminAccessEntry`, and like it before the request runs.
 *
 * Costs nothing for an account without a flag, and nothing while an account
 * is open as its user: the hook has already written that request down.
 */
export async function staffReachEntry(event: AccessEvent): Promise<AdminAccessEntry | null> {
	const routeId = event.route.id;
	const { user, adminUser } = event.locals;
	if (routeId === null || !user || adminUser) return null;

	const viewer = user as { id: string; is_staff?: boolean; is_admin?: boolean };
	if (!viewer.is_staff && !viewer.is_admin) return null;

	for (const reach of STAFF_REACH) {
		if (!reach.routes.some((r) => routeId === r || routeId.startsWith(`${r}/`))) continue;
		const opening = await reach.opens(event, viewer);
		if (opening) return staffEntry(event, viewer.id, opening);
	}
	return null;
}

/**
 * Write down what this request is about to do with admin or staff rights, or
 * refuse it.
 *
 * The hook calls this once the gates have let the request through and before
 * it runs. It returns null when the request may go on: its row is written, it
 * repeats a read recorded a moment ago, or it is not one the record is for.
 * It returns the refusal to send when the row could not be written, so the
 * record has no gaps where the database was slow or gone. `report` is told
 * why, for the error tracker.
 */
export async function recordOrRefuse(
	event: AccessEvent,
	gated: string,
	report: (cause: unknown) => void = () => {}
): Promise<Response | null> {
	if (!event.locals.user) return null;
	try {
		const entry = adminAccessEntry(event, gated) ?? (await staffReachEntry(event));
		if (entry) await writeAdminAccess(entry);
		return null;
	} catch (cause) {
		console.error('[admin-access] could not record the request', cause);
		report(cause);
		return json(
			{
				error:
					'This request could not be recorded, so it was not carried out. Try again in a moment.'
			},
			{ status: 503 }
		);
	}
}

/**
 * Record that staff rights opened something that is not the viewer's own, from
 * the handler that allowed it: a route where one branch does this, and the
 * table above would be the wrong size of tool.
 *
 * Called at the moment the handler lets the request through on the strength
 * of the flag. Also while an account is open as its user: the hook's row for
 * that request names the open account, and what is opened here can be a
 * third person's.
 *
 * Refuses the request (503) when the row cannot be written.
 */
export async function recordStaffAccess(
	event: Pick<RequestEvent, 'locals' | 'request' | 'url' | 'route' | 'getClientAddress'>,
	what: StaffOpening
): Promise<void> {
	const { user, adminUser } = event.locals;
	if (!user) return;

	try {
		await writeAdminAccess(staffEntry(event, (adminUser ?? user).id, what));
	} catch (cause) {
		console.error('[admin-access] could not record staff access', cause);
		error(503, 'This could not be recorded, so it was not opened. Try again in a moment.');
	}
}
