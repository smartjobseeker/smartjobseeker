/**
 * Account erasure — request, revoke, reap, restore.
 *
 * Until this existed there was no user-level delete at all: `/data/settings`
 * removed a single profile and refused if it was your last, `/data/delete` was
 * a 301 to that page, and nothing anywhere removed a `users` row. Honouring an
 * erasure request meant hand-written SQL.
 *
 * The shape follows `planning/DATA-RETENTION.md` §D1 and §D2:
 *
 * - **Hard delete, not anonymise** (D1). "We kept your data with the name filed
 *   off" is a much harder thing to defend than deletion. The one carve-out is
 *   payment history, which has a statutory retention of its own — those rows
 *   are kept with `user_id` nulled and an opaque `deleted_account_ref`.
 * - **A 30-day grace window** (D2). Access is revoked the moment the request is
 *   made; the row survives for 30 days. That is deliberately the same window as
 *   the nightly backups, so "gone from the database" and "gone from the
 *   backups" land on the same day and the promise can be stated without an
 *   asterisk.
 *
 * There is no self-service undo, and that follows from revoking access
 * immediately — someone who cannot sign in cannot click cancel. Restoring
 * inside the window is an admin action, which is also the right shape for the
 * case this protects against: a session that was not the account holder's
 * asking for the account to be destroyed.
 */

import { createHash } from 'node:crypto';
import { and, eq, isNotNull, lte, or, sql } from 'drizzle-orm';
import { dbDirect as db } from '#lib/server/db/index.ts';
import {
	account_deletions,
	billing_customers,
	contacts,
	credential_shares,
	credit_purchases,
	demo_links,
	device_shares,
	feedback_replies,
	import_logs,
	notifications,
	profiles,
	purchase_withdrawals,
	search_form_probe_runs,
	search_tasks,
	sent_emails,
	sessions,
	subscriptions,
	user_feedback,
	user_feedback_subscribers,
	users
} from '#lib/server/db/schema.ts';
import {
	cancelSubscriptionsForAccount,
	forgetBillingCustomers
} from '#lib/server/billing/subscription.ts';
import { forgetAccountInAccessLog } from '#lib/server/admin-access/log.ts';
import { deleteProfile } from '#lib/server/profile/delete.ts';
import { unpinTasksFromDevice } from '#lib/server/device-shares.ts';
import { endDeviceUse } from '#lib/server/device-use.ts';
import { dropDevices, revokeKeys } from './revoke-keys.ts';
import { collectUserFileRefs, reapFileRefs } from '#lib/server/uploads/reap.ts';
import { requireUploadsReachable } from '#lib/server/uploads/index.ts';

/** Days between the request and the row actually going. See D2. */
export const DELETION_GRACE_DAYS = 30;

/**
 * The opaque reference that survives an account.
 *
 * A SHA-256 of the user id: enough to answer "was this account deleted, and
 * when" to someone who already holds the id, and nothing at all to someone who
 * does not. Storing the email instead would recreate the record the deletion
 * was supposed to destroy.
 */
export function accountRef(userId: string): string {
	return createHash('sha256').update(userId).digest('hex');
}

/** The subscription could not be ended, so the deletion was not started. */
export class SubscriptionCancelError extends Error {
	constructor(cause: unknown) {
		super('Could not cancel the subscription', { cause });
		this.name = 'SubscriptionCancelError';
	}
}

export interface DeletionRequest {
	requestedAt: Date;
	/** When the reaper will remove the row, absent an admin restore. */
	scheduledFor: Date;
}

/**
 * Ask for an account to be erased.
 *
 * Everything here is reversible by `cancelAccountDeletion` **except** the
 * credentials, which are revoked rather than paused. That asymmetry is
 * deliberate: a key that has been pointed at a deleted account should not come
 * back to life on a restore, and re-issuing one is a button. Sessions,
 * schedules and shares are the things a restored account needs back, and none
 * of them survive a revoke either — they are re-established by signing in.
 *
 * The paid subscription ends here too, and first: access goes with the
 * request, so a subscription left running bills for an account nobody can
 * sign in to. If the payment provider cannot be reached this throws
 * `SubscriptionCancelError` with nothing changed, so the request can simply be
 * made again. A restore does not bring the subscription back; subscribing
 * again is a button, like the keys.
 */
export async function requestAccountDeletion(
	userId: string,
	opts: { by?: 'user' | 'admin' } = {}
): Promise<DeletionRequest> {
	const requestedAt = new Date();

	try {
		await cancelSubscriptionsForAccount(userId);
	} catch (cause) {
		throw new SubscriptionCancelError(cause);
	}

	await db.update(users).set({ deletion_requested_at: requestedAt }).where(eq(users.id, userId));

	await revokeAccess(userId, requestedAt);

	const scheduledFor = new Date(requestedAt);
	scheduledFor.setDate(scheduledFor.getDate() + DELETION_GRACE_DAYS);

	console.log(
		`[account-delete] ${accountRef(userId).slice(0, 12)} requested by ${opts.by ?? 'user'}; reap at ${scheduledFor.toISOString()}`
	);

	return { requestedAt, scheduledFor };
}

/**
 * Shut an account out without touching its data: sessions, the bearer keys
 * that never reach the session gate, the access other people granted it, its
 * demo links and its scheduled searches. Shared by an erasure request and by
 * a suspension (`suspend.ts`), which revoke access the same way.
 *
 * The flag that stops a fresh sign-in (`deletion_requested_at`,
 * `suspended_at`) is the caller's to set first.
 */
export async function revokeAccess(userId: string, at: Date): Promise<void> {
	// Force sign-out everywhere. The gate in hooks.server.ts is what stops a
	// fresh sign-in from simply minting another one.
	await db.delete(sessions).where(eq(sessions.userId, userId));

	// Kill the credentials that bypass the session gate entirely — device keys
	// and MCP keys authenticate on a bearer token and never reach `locals.user`.
	const revokedKeys = await revokeKeys(userId);

	// Stop granting other people access to this account's devices and logins.
	const shared = await db
		.delete(device_shares)
		.where(eq(device_shares.shared_with, userId))
		.returning({ apiKeyId: device_shares.api_key_id });
	// Or its tasks would run there again when the owner shares the device anew,
	// after a suspension that was lifted (SEC-128).
	for (const { apiKeyId } of shared) await unpinTasksFromDevice(apiKeyId, userId);
	await db.delete(credential_shares).where(eq(credential_shares.shared_with, userId));
	await db
		.update(demo_links)
		.set({ status: 'revoked' })
		.where(and(eq(demo_links.created_by, userId), eq(demo_links.status, 'active')));

	// Nothing should keep scraping on behalf of an account that has asked to be
	// gone, or been shut out. `user_paused_at` is the column that means "hands
	// off" to the auto-import reconciler, which is exactly the intent here.
	await db
		.update(search_tasks)
		.set({ is_active: false, user_paused_at: at })
		.where(
			sql`${search_tasks.profile_id} IN (SELECT id FROM ${profiles} WHERE user_id = ${userId})`
		);

	// Last, since these ask other services, which may be slow.
	await dropDevices(revokedKeys);
	for (const { apiKeyId } of shared) await endDeviceUse(apiKeyId, userId);
}

/**
 * Undo a pending deletion, inside the window. Admin-only by construction — see
 * the module docstring for why there is no self-service path.
 *
 * Credentials revoked by the request stay revoked; everything else comes back
 * by signing in. Search tasks are deliberately **not** un-paused: the account
 * holder decides what starts running again, and a job search that resumes
 * itself on someone else's action is the surprise this avoids.
 */
export async function cancelAccountDeletion(userId: string): Promise<boolean> {
	const res = await db
		.update(users)
		.set({ deletion_requested_at: null, updatedAt: new Date() })
		.where(and(eq(users.id, userId), isNotNull(users.deletion_requested_at)));
	return (res.rowCount ?? 0) > 0;
}

export interface ErasureResult {
	accountRef: string;
	profilesDeleted: number;
	filesDeleted: number;
	blobsUnlinked: number;
	mediaUnlinked: number;
	unlinkFailures: { path: string; error: string }[];
}

/**
 * Erase one account, for real.
 *
 * Order is load-bearing throughout:
 *
 * 1. Read the file references while the rows that name them still exist.
 * 2. End any subscription still running (the request did this, but accounts
 *    whose request predates that, or whose subscription Stripe revived, have
 *    not had it), take the person out of the Stripe customer, then stamp the
 *    billing carve-out **before** the delete, because the FK sets `user_id`
 *    to null on the way out and the link would otherwise be gone.
 * 3. Clear the six tables that carry a `user_id` with no foreign key behind it
 *    — `DELETE FROM users` does not touch those, and nothing would say so.
 *    A seventh, the record of admin access, keeps its rows and has the
 *    account's id replaced in them.
 * 4. Delete profiles through `deleteProfile`, so per-profile bytes go too.
 * 5. Reap whatever files nothing references any more (a first pass follows
 *    step 3, for the files only the account named).
 * 6. Record that it happened, without recording who it happened to.
 * 7. Delete the user; the remaining 20 FKs cascade.
 *
 * **The user row goes last, so a run that is cut short can be run again.**
 * Until 2026-12-06 the row went before the reap and the record. A restart
 * between them left the account's files with nothing to find them by and no
 * record that an erasure had happened, and the daily sweep, which looks for
 * the user row, never came back. Now every step before the last can be
 * repeated: the sweep finds the row still stamped and starts over, and a step
 * that already ran finds nothing left to do.
 *
 * What a second run cannot see is a file whose row went in the first run and
 * whose reap did not. So each reap follows its delete at once (after step 3
 * here, and inside `deleteProfile`), which leaves a restart between two
 * statements, not across the whole erasure. A file lost in that gap is one
 * for `scripts/sweep-orphaned-files.ts`, which is run by hand on purpose
 * (sjs-ops docs/MAINTENANCE.md says why it is not scheduled).
 *
 * An account whose address was never confirmed, and that was never used, says
 * nothing of whose address it is: anybody can have typed it. What came in under
 * that address is not the account's then, and stays.
 */
export async function eraseAccount(
	userId: string,
	opts: { by?: 'user' | 'admin' | 'unconfirmed' } = {}
): Promise<ErasureResult> {
	const ref = accountRef(userId);

	const existing = await db.query.users.findFirst({
		where: eq(users.id, userId),
		columns: {
			id: true,
			email: true,
			emailVerified: true,
			last_seen_at: true,
			deletion_requested_at: true
		}
	});
	if (!existing) throw new Error(`No such user: ${userId}`);

	const addressProven = !!existing.emailVerified || !!existing.last_seen_at;
	if (!addressProven) await letGoOfAddress(userId, existing.email);

	const refs = await collectUserFileRefs(userId);
	// Before anything is deleted: where the uploads cannot be seen, every reap
	// below would delete the rows, keep the files and report success. Only
	// when there are files, so an instance that never stored one can erase.
	// A throw leaves the account whole; the daily sweep tries again.
	if (refs.fileIds.length > 0 || refs.mediaPaths.length > 0) {
		await requireUploadsReachable();
	}

	// 2 — nothing may keep charging once the row that links to it is gone. A
	// failure throws and leaves the account whole; the daily sweep tries again.
	await cancelSubscriptionsForAccount(userId);
	// The payment provider's own record of the customer: kept, without the
	// person in it. Before the stamps below, which is the last moment the
	// customer can still be found by the account's id.
	await forgetBillingCustomers(userId, ref);

	// The payment carve-out (D1). Statutory retention outlives the right to
	// erasure, so these rows stay; the FK nulls `user_id` and this is what keeps
	// them reconcilable afterwards.
	await db
		.update(billing_customers)
		.set({ deleted_account_ref: ref })
		.where(eq(billing_customers.user_id, userId));
	await db
		.update(subscriptions)
		.set({ deleted_account_ref: ref })
		.where(eq(subscriptions.user_id, userId));
	await db
		.update(credit_purchases)
		.set({ deleted_account_ref: ref })
		.where(eq(credit_purchases.user_id, userId));
	// A withdrawal is kept with the refund it led to, without the name and
	// address its maker stated: Stripe's own records say who was paid back.
	await db
		.update(purchase_withdrawals)
		.set({ deleted_account_ref: ref, name: null, email: null })
		.where(eq(purchase_withdrawals.user_id, userId));

	// 3 — the tables a `DELETE FROM users` silently leaves behind. Each of these
	// carries a user_id with no FK, so nothing cascades and nothing complains.
	await db.delete(import_logs).where(eq(import_logs.user_id, userId));
	await db.delete(notifications).where(eq(notifications.user_id, userId));
	await db.delete(sent_emails).where(eq(sent_emails.user_id, userId));
	// Which sites the account set up: a run outlives its import task, to count
	// toward the day's limit (import-tasks/site-setup.ts).
	await db
		.delete(search_form_probe_runs)
		.where(eq(search_form_probe_runs.triggered_by_user_id, userId));
	// user_feedback cascades to feedback_replies, user_feedback_subscribers and
	// user_feedback_files by FK; the file rows those pointed at are picked up by
	// the reap below.
	await db.delete(user_feedback).where(eq(user_feedback.user_id, userId));
	// Support mail from the account's address, or matched to the account when
	// it came in. These have no user_id (support/tickets.ts) and would
	// otherwise wait out the support retention window.
	if (addressProven) {
		await db
			.delete(user_feedback)
			.where(
				and(
					eq(user_feedback.channel, 'email'),
					or(
						eq(user_feedback.account_user_id, userId),
						sql`lower(${user_feedback.contact_email}) = ${existing.email.toLowerCase()}`
					)
				)
			);
	}
	// That cascade follows the ticket, so it takes what others wrote on this
	// account's tickets and leaves what this account wrote on theirs: a reply,
	// and the note that it wanted to hear about a ticket. Both name the account
	// with no foreign key, and both stayed until 2026-12-06.
	await db.delete(feedback_replies).where(eq(feedback_replies.user_id, userId));
	await db.delete(user_feedback_subscribers).where(eq(user_feedback_subscribers.user_id, userId));
	// The record of admin access is the one table here that keeps its rows:
	// that an admin opened this account stays on record, without the id that
	// says whose account it was (admin-access/log.ts).
	await forgetAccountInAccessLog(userId, ref);
	// The files those rows named, at once: after a restart they would have no
	// row to find them by. A file a profile still names is kept by this pass,
	// and goes with the profile below.
	const early = await reapFileRefs(refs);

	// 4 — profiles, one at a time, so each gets its own byte cleanup.
	const owned = await db.query.profiles.findMany({
		where: eq(profiles.user_id, userId),
		columns: { id: true }
	});
	for (const p of owned) {
		await deleteProfile(p.id);
	}

	// 5 — anything the per-profile passes could not claim (account-scoped
	// attachments, and files two records shared until one of them went). The
	// rows that named them went in steps 3 and 4.
	const reaped = await reapFileRefs(refs);
	reaped.filesDeleted += early.filesDeleted;
	reaped.blobsUnlinked += early.blobsUnlinked;
	reaped.mediaUnlinked += early.mediaUnlinked;
	reaped.failures.push(...early.failures);

	// 6 — the proof, with no PII in it. Kept as first written if this is a
	// second run: that one counted the files, and this one found them gone.
	await db
		.insert(account_deletions)
		.values({
			account_ref: ref,
			requested_at: existing.deletion_requested_at ?? new Date(),
			requested_by: opts.by ?? 'user',
			profiles_deleted: owned.length,
			files_deleted: reaped.filesDeleted,
			blobs_unlinked: reaped.blobsUnlinked,
			unlink_failures: reaped.failures.length
		})
		.onConflictDoNothing();

	// 7 — the account itself, last.
	await db.delete(users).where(eq(users.id, userId));

	// A file something under the user row still pointed at was kept by step 5.
	// Nothing points at it now.
	if (reaped.filesRetained > 0) {
		const late = await reapFileRefs(refs);
		reaped.filesDeleted += late.filesDeleted;
		reaped.blobsUnlinked += late.blobsUnlinked;
		reaped.failures.push(...late.failures);
	}

	if (reaped.failures.length > 0) {
		console.error(
			`[account-delete] ${ref.slice(0, 12)}: ${reaped.failures.length} file(s) survived the erasure`,
			reaped.failures
		);
	}

	return {
		accountRef: ref,
		profilesDeleted: owned.length,
		filesDeleted: reaped.filesDeleted,
		blobsUnlinked: reaped.blobsUnlinked,
		mediaUnlinked: reaped.mediaUnlinked,
		unlinkFailures: reaped.failures
	};
}

/**
 * Part an account from what came in under an address it never proved to be its
 * own: support mail from there, and contact requests to it, which wait for the
 * address as they do when it has no account (contacts.ts).
 */
async function letGoOfAddress(userId: string, email: string): Promise<void> {
	await db
		.update(user_feedback)
		.set({ account_user_id: null })
		.where(eq(user_feedback.account_user_id, userId));
	const address = email.trim().toLowerCase();
	await db
		.update(contacts)
		.set({ recipient_id: null, recipient_email: address })
		.where(
			and(
				eq(contacts.recipient_id, userId),
				sql`NOT EXISTS (SELECT 1 FROM contacts c WHERE c.requester_id = ${contacts.requester_id}
					AND c.recipient_id IS NULL AND c.recipient_email = ${address})`
			)
		);
}

export interface ReapAccountsResult {
	due: number;
	erased: number;
	failed: { accountRef: string; error: string }[];
}

/**
 * The scheduled half: erase every account whose grace window has closed.
 *
 * One account failing must not stop the rest — an erasure that stalls behind
 * an unrelated error is an erasure that quietly does not happen.
 */
export async function reapDeletedAccounts(
	opts: { graceDays?: number; now?: Date } = {}
): Promise<ReapAccountsResult> {
	const graceDays = opts.graceDays ?? DELETION_GRACE_DAYS;
	const cutoff = new Date(opts.now ?? new Date());
	cutoff.setDate(cutoff.getDate() - graceDays);

	const due = await db.query.users.findMany({
		where: and(isNotNull(users.deletion_requested_at), lte(users.deletion_requested_at, cutoff)),
		columns: { id: true }
	});

	const result: ReapAccountsResult = { due: due.length, erased: 0, failed: [] };

	for (const u of due) {
		try {
			await eraseAccount(u.id);
			result.erased++;
		} catch (err) {
			result.failed.push({
				accountRef: accountRef(u.id),
				error: err instanceof Error ? err.message : String(err)
			});
		}
	}

	return result;
}
