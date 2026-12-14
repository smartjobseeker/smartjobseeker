/**
 * The record of what was done with admin and staff rights.
 *
 * An admin can open any account as its user, read stored mail and AI answers,
 * and download any file. Until this record nothing said that any of it had
 * happened: not which account was opened, not which file was fetched, and not
 * whether a session that should never have been an admin had used an admin
 * page. One row is written per request, in three kinds:
 *
 * - `admin`: a request to an admin page or endpoint that the admin gate let
 *   through (hooks.server.ts).
 * - `as_user`: any other request made while an admin has an account open as
 *   its user. Every one of them reads or changes that user's data.
 * - `staff`: staff rights used outside the admin pages to open something that
 *   is not the viewer's own, written by the handler that allowed it
 *   (`recordStaffAccess` in ./request.ts).
 *
 * Two rules shape the rest.
 *
 * **Written first, and no row means no answer.** The row goes in before the
 * request runs, and a request whose row cannot be written is refused. A record
 * that is skipped when the database is slow would be missing exactly when
 * something is wrong.
 *
 * **It holds references, not content.** A row says who, when, from where and
 * which path. The path carries the ids (`/admin/users/<id>`,
 * `?fileId=<uuid>`), which resolve for as long as the thing exists. What an
 * admin typed into a search box is left out (`recordableQuery`), because that
 * can be a name or an address and the row outlives the account it names.
 *
 * This module has no request types, because the worker reaches it too: the
 * prune runs there (./retention.ts), and so does account erasure.
 */

import { eq, or, sql } from 'drizzle-orm';
import { dbDirect as db } from '#lib/server/db/index.ts';
import { admin_access_log } from '#lib/server/db/schema.ts';

export const ADMIN_ACCESS_KINDS = ['admin', 'as_user', 'staff'] as const;
export type AdminAccessKind = (typeof ADMIN_ACCESS_KINDS)[number];

/** One row, before the database gives it an id and a time. */
export interface AdminAccessEntry {
	kind: AdminAccessKind;
	/** The signed-in account whose rights were used. */
	adminUserId: string;
	/** The account the request was about, where the request names one. */
	targetUserId: string | null;
	method: string;
	/** The id of the route that ran, layout groups included. */
	route: string | null;
	path: string;
	query: string | null;
	/** The form action a POST named. */
	action: string | null;
	/** What was opened, when the handler says so itself: `job:123`. */
	subject: string | null;
	ipAddress: string | null;
	userAgent: string | null;
}

const MAX_PATH = 500;
const MAX_QUERY = 500;

/**
 * Query parameters whose values are kept: they name a record, a page of a
 * list or a filter with a fixed set of values. Every other parameter is
 * recorded by name with its value left out.
 *
 * `admin-access.test.ts` reads the admin routes and fails when one of them
 * reads a parameter that is in neither list, so a new one is decided on and
 * not forgotten.
 */
export const KEPT_QUERY_PARAMS: ReadonlySet<string> = new Set([
	'admin',
	'category',
	'channel',
	'concept',
	'feedbackId',
	'fileId',
	'handler',
	'id',
	'kind',
	'limit',
	'logId',
	'offset',
	'page',
	'period',
	'profile',
	'provider',
	'since',
	'status',
	'target',
	'ticket',
	'type',
	'usage'
]);

/** Parameters that can hold typed text. Recorded by name only. */
export const DROPPED_QUERY_PARAMS: ReadonlySet<string> = new Set(['q', 'search']);

/** A value that is an id, a number or a short keyword, and nothing longer. */
const PLAIN_VALUE = /^[A-Za-z0-9_.:-]{1,64}$/;
const PLAIN_NAME = /^[A-Za-z0-9_.-]{1,32}$/;

/**
 * The part of a query string worth keeping, and the form action in it.
 *
 * SvelteKit names a form action as a bare key with a leading slash
 * (`?/suspend_account`), which is the most telling part of a POST and is
 * returned on its own. Of the rest, only the parameters in
 * `KEPT_QUERY_PARAMS` keep their value, and only when it looks like an id or
 * a keyword. Anything else is written as `name=~`: that it was sent is part
 * of the record, what was typed is not.
 */
export function recordableQuery(search: URLSearchParams): {
	query: string | null;
	action: string | null;
} {
	let action: string | null = null;
	const kept: string[] = [];
	for (const [name, value] of search) {
		if (name.startsWith('/')) {
			if (action === null) action = name.slice(1, 65);
			continue;
		}
		if (!PLAIN_NAME.test(name)) continue;
		kept.push(
			KEPT_QUERY_PARAMS.has(name) && PLAIN_VALUE.test(value) ? `${name}=${value}` : `${name}=~`
		);
	}
	const query = kept.join('&').slice(0, MAX_QUERY);
	return { query: query || null, action };
}

/**
 * How long one admin's repeat of the same read is counted as the first one.
 *
 * Some pages ask the same thing again every few seconds while they are open:
 * a status that refreshes, and on the dev box the live view, whose every file
 * asks `/api/admin/session` first. One row per repeat would bury the rows that
 * say something. A repeat within the window, from the same address and the
 * same browser, is the same person looking at the same thing, so it adds
 * nothing. Only reads are held back: every write is its own row.
 */
export const REPEAT_WINDOW_MS = 5 * 60 * 1000;
const REPEAT_KEYS_MAX = 5000;

/** When this process last recorded each read, oldest first. */
const recordedAt = new Map<string, number>();

function repeatKey(entry: AdminAccessEntry): string {
	return [
		entry.kind,
		entry.adminUserId,
		entry.targetUserId ?? '',
		entry.path,
		entry.query ?? '',
		entry.subject ?? '',
		// Where it came from is part of what a repeat is. The same read from
		// another address or another browser is the thing the record most needs
		// to show: someone else on the admin's session.
		entry.ipAddress ?? '',
		entry.userAgent ?? ''
	].join('|');
}

/** Whether this read was recorded so recently that it need not be again. */
export function isRepeatRead(entry: AdminAccessEntry, now: number = Date.now()): boolean {
	if (entry.method !== 'GET' && entry.method !== 'HEAD') return false;
	const last = recordedAt.get(repeatKey(entry));
	return last !== undefined && now - last < REPEAT_WINDOW_MS;
}

function rememberRead(entry: AdminAccessEntry, now: number): void {
	if (entry.method !== 'GET' && entry.method !== 'HEAD') return;
	const key = repeatKey(entry);
	// Deleted first so the key moves to the end: the map stays in the order
	// the reads were last recorded, and the first key is the one to drop.
	recordedAt.delete(key);
	recordedAt.set(key, now);
	if (recordedAt.size > REPEAT_KEYS_MAX) {
		const oldest = recordedAt.keys().next().value;
		if (oldest !== undefined) recordedAt.delete(oldest);
	}
}

/** Test seam: forget which reads this process has recorded. */
export function forgetRecordedReads(): void {
	recordedAt.clear();
}

/**
 * Write one row, unless it repeats a read recorded a moment ago.
 *
 * Throws when the row cannot be written. The callers turn that into a refusal
 * and must not catch it into a pass: see the top of this file.
 */
export async function writeAdminAccess(
	entry: AdminAccessEntry,
	now: number = Date.now()
): Promise<void> {
	if (isRepeatRead(entry, now)) return;
	await db.insert(admin_access_log).values({
		kind: entry.kind,
		admin_user_id: entry.adminUserId,
		target_user_id: entry.targetUserId,
		method: entry.method.slice(0, 8),
		route: entry.route,
		path: entry.path.slice(0, MAX_PATH),
		query: entry.query,
		action: entry.action,
		subject: entry.subject?.slice(0, 64) ?? null,
		ip_address: entry.ipAddress?.slice(0, 64) ?? null,
		user_agent: entry.userAgent?.slice(0, 255) ?? null
	});
	// Only once the row is in: a failed write must not make the next try a repeat.
	rememberRead(entry, now);
}

/** What stands in a row for an account that has been erased. */
export function erasedAccountMark(accountRef: string): string {
	return `erased:${accountRef}`;
}

/**
 * Take an erased account out of the record as the one who was looked at, and
 * keep the record.
 *
 * The rows stay, because "an admin opened this account on that day" is what
 * the record is for and an erasure does not make it untrue. What goes is the
 * id of the account that was opened: it is replaced with the opaque reference
 * `account_deletions` keeps, in `target_user_id` and wherever the path or the
 * query carried it. Someone who still holds the id can find the rows by
 * hashing it. Nobody else can tell whose they were.
 *
 * **`admin_user_id` is never rewritten.** That column says whose rights were
 * used, and it is the half of a row an erasure must not be able to blur: if
 * deleting an account also took its id off what it had done as an admin,
 * deleting the account would be the way to cover the tracks. An account that
 * was an admin and is erased therefore leaves its id here, pointing at no
 * account, until the rows reach the end of their window. The one place it is
 * replaced is a path that names it as the account being looked at.
 *
 * Runs before the user row is deleted and can be run again: a second pass
 * finds nothing left to replace.
 */
export async function forgetAccountInAccessLog(userId: string, accountRef: string): Promise<void> {
	// An empty needle is found in every string, which would touch every row.
	if (!userId) return;
	const mark = erasedAccountMark(accountRef);
	await db
		.update(admin_access_log)
		.set({
			target_user_id: sql`CASE WHEN ${admin_access_log.target_user_id} = ${userId} THEN ${mark} ELSE ${admin_access_log.target_user_id} END`,
			path: sql`replace(${admin_access_log.path}, ${userId}, 'erased')`,
			query: sql`replace(${admin_access_log.query}, ${userId}, 'erased')`
		})
		.where(
			or(
				eq(admin_access_log.target_user_id, userId),
				sql`strpos(${admin_access_log.path}, ${userId}) > 0`,
				sql`strpos(coalesce(${admin_access_log.query}, ''), ${userId}) > 0`
			)
		);
}
