/**
 * Contacts service: manage user-to-user contact relationships.
 *
 * ## A request does not say whether an address has an account
 *
 * A request needs only an email address, so whatever its answer differs on
 * tells the sender whether that address belongs to a user. It used to answer
 * "No user found with that email address", and before that it showed the
 * name and picture behind the address. Now a request is stored and shown the
 * same way either way:
 *
 * - To an address with no account, the row carries the address alone
 *   (`recipient_id` null). Nobody is mailed. When that address signs up and is
 *   verified, the request is theirs (`claimRequestsFor`).
 * - The sender sees "pending" and the address they typed, with no account id,
 *   until the request is accepted. A decline looks pending to them too: a
 *   request that vanished on a decline would say there was someone to decline.
 * - Every request that is not accepted closes after `REQUEST_OPEN_DAYS`, on an
 *   account or not, and is then deleted (`pruneExpiredContactRequests`). If
 *   only requests to strangers lingered, their age would give the answer away.
 *
 * Requests are also rate limited per account (`contactRequestRateLimiter`).
 */

import { db, dbDirect } from '#lib/server/db/index.ts';
import { and, desc, eq, gte, inArray, isNull, lt, or, sql } from 'drizzle-orm';
import { contacts, users } from '#lib/server/db/schema.ts';
import { createNotification } from '#lib/server/notifications.ts';

export type ContactStatus = 'pending' | 'accepted' | 'declined';

export interface ContactWithUser {
	id: number;
	status: string;
	date_created: Date | null;
	user: {
		id: string;
		name: string | null;
		email: string;
		image: string | null;
	};
	direction: 'sent' | 'received';
}

/** Days a request stays open before it closes unanswered. */
export const REQUEST_OPEN_DAYS = 30;

const DAY_MS = 24 * 60 * 60 * 1000;

function openSince(now: Date = new Date()): Date {
	return new Date(now.getTime() - REQUEST_OPEN_DAYS * DAY_MS);
}

/** Accepted, or a request that has not yet closed. */
function stillOpen(cutoff: Date) {
	return or(eq(contacts.status, 'accepted'), gte(contacts.date_created, cutoff));
}

function isOpen(row: { status: string; date_created: Date | null }, cutoff: Date): boolean {
	return row.status === 'accepted' || (!!row.date_created && row.date_created >= cutoff);
}

/**
 * What the sender of an open request sees of the other side: the address they
 * typed. No name, no picture and no account id, because a request to an
 * address with no account has none of them.
 */
function typedAddress(email: string) {
	return { id: '', name: null, email, image: null };
}

/**
 * Tell the recipient, without making the sender wait for it: the answer to a
 * request must take as long for an address with an account as for one
 * without (see the send endpoint's minimum response time).
 */
function notifyRequestLater(recipientId: string, requesterId: string): void {
	void notifyRequest(recipientId, requesterId).catch(() => {});
}

async function notifyRequest(recipientId: string, requesterId: string): Promise<void> {
	const requester = await db.query.users.findFirst({
		where: eq(users.id, requesterId),
		columns: { name: true, email: true }
	});
	const requesterName = requester?.name || requester?.email || 'Someone';
	await createNotification({
		userId: recipientId,
		type: 'contact_request',
		title: `${requesterName} sent you a contact request`,
		link: '/contacts'
	}).catch(() => {});
}

/**
 * Give an account the requests that were sent to its address before it had
 * one. Only a verified address claims them: whoever signs up with an address
 * they do not own never gets past verification.
 *
 * A request from someone the account is already linked with, in either
 * direction, is dropped rather than claimed: the pair can only have one row.
 * Returns how many requests were claimed.
 */
export async function claimRequestsFor(userId: string): Promise<number> {
	const user = await db.query.users.findFirst({
		where: eq(users.id, userId),
		columns: { email: true, emailVerified: true }
	});
	if (!user?.emailVerified || !user.email) return 0;
	const email = user.email.trim().toLowerCase();

	await db.execute(sql`
		DELETE FROM contacts c
		WHERE c.recipient_id IS NULL AND c.recipient_email = ${email}
		AND (
			c.requester_id = ${userId}
			OR EXISTS (
				SELECT 1 FROM contacts d
				WHERE (d.requester_id = c.requester_id AND d.recipient_id = ${userId})
				OR (d.requester_id = ${userId} AND d.recipient_id = c.requester_id)
			)
		)`);

	const claimed = await db
		.update(contacts)
		.set({ recipient_id: userId, date_updated: new Date() })
		.where(and(isNull(contacts.recipient_id), eq(contacts.recipient_email, email)))
		.returning({
			requester_id: contacts.requester_id,
			status: contacts.status,
			date_created: contacts.date_created
		});

	const cutoff = openSince();
	for (const row of claimed) {
		if (row.status === 'pending' && isOpen(row, cutoff)) {
			await notifyRequest(userId, row.requester_id);
		}
	}
	return claimed.length;
}

/**
 * List all contacts for a user (both sent and received, accepted + pending)
 */
export async function listContacts(userId: string): Promise<ContactWithUser[]> {
	await claimRequestsFor(userId);
	const cutoff = openSince();

	const [sent, received] = await Promise.all([
		db.query.contacts.findMany({
			where: and(
				eq(contacts.requester_id, userId),
				inArray(contacts.status, ['pending', 'accepted', 'declined']),
				stillOpen(cutoff)
			),
			columns: {
				id: true,
				status: true,
				date_created: true,
				recipient_email: true
			},
			with: {
				user_recipient_id: {
					columns: { id: true, name: true, email: true, image: true }
				}
			},
			orderBy: desc(contacts.date_created)
		}),
		db.query.contacts.findMany({
			where: and(
				eq(contacts.recipient_id, userId),
				inArray(contacts.status, ['pending', 'accepted']),
				stillOpen(cutoff)
			),
			columns: {
				id: true,
				status: true,
				date_created: true
			},
			with: {
				user_requester_id: {
					columns: { id: true, name: true, email: true, image: true }
				}
			},
			orderBy: desc(contacts.date_created)
		})
	]);

	return [
		...sent.map((c) =>
			c.status === 'accepted' && c.user_recipient_id
				? {
						id: c.id,
						status: c.status,
						date_created: c.date_created,
						user: c.user_recipient_id,
						direction: 'sent' as const
					}
				: {
						id: c.id,
						// A decline reads as pending to the sender; see the note at the top.
						status: 'pending',
						date_created: c.date_created,
						user: typedAddress(c.recipient_email ?? c.user_recipient_id?.email ?? ''),
						direction: 'sent' as const
					}
		),
		...received.map((c) => ({
			id: c.id,
			status: c.status,
			date_created: c.date_created,
			user: c.user_requester_id,
			direction: 'received' as const
		}))
	];
}

/**
 * List only accepted contacts for a user (for sharing UI)
 */
export async function listAcceptedContacts(userId: string) {
	const allContacts = await listContacts(userId);
	return allContacts.filter((c) => c.status === 'accepted');
}

type SendResult = { success: boolean; error?: string; contact?: ContactWithUser };

const ALREADY_PENDING: SendResult = {
	success: false,
	error: 'A contact request is already pending'
};

/**
 * Send a contact request by email. The answer is the same whether or not the
 * address has an account; see the note at the top.
 */
export async function sendContactRequest(
	requesterId: string,
	recipientEmail: string
): Promise<SendResult> {
	const email = recipientEmail.trim().toLowerCase();
	const now = new Date();
	const cutoff = openSince(now);
	const opened = (id: number, date_created: Date | null): SendResult => ({
		success: true,
		contact: { id, status: 'pending', date_created, user: typedAddress(email), direction: 'sent' }
	});

	const recipient = await db.query.users.findFirst({
		where: eq(users.email, email),
		columns: { id: true }
	});

	if (recipient?.id === requesterId) {
		return { success: false, error: 'You cannot add yourself as a contact' };
	}

	// The request this sender already has open to the address itself.
	const addressed = await db.query.contacts.findFirst({
		where: and(
			eq(contacts.requester_id, requesterId),
			isNull(contacts.recipient_id),
			eq(contacts.recipient_email, email)
		),
		columns: { id: true, status: true, date_created: true }
	});

	if (!recipient) {
		if (addressed) {
			if (isOpen(addressed, cutoff)) return ALREADY_PENDING;
			await db
				.update(contacts)
				.set({ status: 'pending', date_created: now, date_updated: now })
				.where(eq(contacts.id, addressed.id));
			return opened(addressed.id, now);
		}
		const [created] = await db
			.insert(contacts)
			.values({ requester_id: requesterId, recipient_email: email })
			.onConflictDoNothing()
			.returning({ id: contacts.id, date_created: contacts.date_created });
		return created ? opened(created.id, created.date_created) : ALREADY_PENDING;
	}

	// Check if contact already exists (in either direction)
	let existing = await db.query.contacts.findFirst({
		where: or(
			and(eq(contacts.requester_id, requesterId), eq(contacts.recipient_id, recipient.id)),
			and(eq(contacts.requester_id, recipient.id), eq(contacts.recipient_id, requesterId))
		),
		columns: { id: true, requester_id: true, status: true, date_created: true }
	});

	// A request sent before the address had an account, not yet claimed.
	if (addressed) {
		if (existing) {
			await db.delete(contacts).where(eq(contacts.id, addressed.id));
		} else {
			await db
				.update(contacts)
				.set({ recipient_id: recipient.id })
				.where(eq(contacts.id, addressed.id));
			existing = { ...addressed, requester_id: requesterId };
		}
	}

	if (existing) {
		if (existing.status === 'accepted') {
			return { success: false, error: 'You are already contacts' };
		}
		const open = isOpen(existing, cutoff);
		// Our own open request, pending or declined: it reads as pending to us.
		if (existing.requester_id === requesterId && open) return ALREADY_PENDING;
		// Theirs, still open: it is in our list of requests received.
		if (existing.requester_id !== requesterId && existing.status === 'pending' && open) {
			return ALREADY_PENDING;
		}
		// Closed, or theirs and declined by us: start again, from us.
		await db
			.update(contacts)
			.set({
				requester_id: requesterId,
				recipient_id: recipient.id,
				recipient_email: email,
				status: 'pending',
				date_created: now,
				date_updated: now
			})
			.where(eq(contacts.id, existing.id));
		notifyRequestLater(recipient.id, requesterId);
		return opened(existing.id, now);
	}

	// A request sent at the same moment may have won the race; answer as the
	// path without an account does.
	const [created] = await db
		.insert(contacts)
		.values({ requester_id: requesterId, recipient_id: recipient.id, recipient_email: email })
		.onConflictDoNothing()
		.returning({ id: contacts.id, date_created: contacts.date_created });
	if (!created) return ALREADY_PENDING;

	notifyRequestLater(recipient.id, requesterId);
	return opened(created.id, created.date_created);
}

/**
 * Accept a contact request (only the recipient can accept)
 */
export async function acceptContact(contactId: number, userId: string): Promise<boolean> {
	const result = await db
		.update(contacts)
		.set({
			status: 'accepted',
			date_updated: new Date()
		})
		.where(
			and(
				eq(contacts.id, contactId),
				eq(contacts.recipient_id, userId),
				eq(contacts.status, 'pending'),
				gte(contacts.date_created, openSince())
			)
		);
	return (result.rowCount ?? 0) > 0;
}

/**
 * Decline a contact request (only the recipient can decline)
 */
export async function declineContact(contactId: number, userId: string): Promise<boolean> {
	const result = await db
		.update(contacts)
		.set({
			status: 'declined',
			date_updated: new Date()
		})
		.where(
			and(
				eq(contacts.id, contactId),
				eq(contacts.recipient_id, userId),
				eq(contacts.status, 'pending'),
				gte(contacts.date_created, openSince())
			)
		);
	return (result.rowCount ?? 0) > 0;
}

/**
 * Remove a contact (either user can remove). Cascades to any device or
 * credential shares between the two users in either direction — those are
 * meaningless once the contact relationship is gone.
 *
 * Order matters: cascade runs first, while the contact relationship still
 * exists, then the contact row is deleted. If the cascade fails the contact
 * stays and the caller can retry — better than leaving orphaned shares
 * behind that would still be honored by `hasCredentialAccess` /
 * `hasDeviceAccess`.
 */
export async function removeContact(contactId: number, userId: string): Promise<boolean> {
	const contact = await db.query.contacts.findFirst({
		where: and(
			eq(contacts.id, contactId),
			or(eq(contacts.requester_id, userId), eq(contacts.recipient_id, userId))
		),
		columns: { requester_id: true, recipient_id: true }
	});
	if (!contact) return false;

	// A request to an address with no account has nothing shared to revoke.
	if (contact.recipient_id) {
		const { revokeAllSharesBetweenContacts } = await import('#lib/server/credential-shares.ts');
		await revokeAllSharesBetweenContacts(contact.requester_id, contact.recipient_id);
	}

	const result = await db
		.delete(contacts)
		.where(
			and(
				eq(contacts.id, contactId),
				or(eq(contacts.requester_id, userId), eq(contacts.recipient_id, userId))
			)
		);
	return (result.rowCount ?? 0) > 0;
}

/**
 * Ensure two users are accepted contacts, creating or upgrading the row as
 * needed. Idempotent — safe to call when they're already contacts.
 *
 * Used by flows where the relationship is established by an out-of-band consent
 * (e.g. accepting a device-invite link) rather than the normal request/accept
 * handshake, so no notification is sent. Checks both directions because the
 * pair index is directional.
 */
export async function ensureAcceptedContact(userA: string, userB: string): Promise<void> {
	if (userA === userB) return;

	const existing = await db.query.contacts.findFirst({
		where: or(
			and(eq(contacts.requester_id, userA), eq(contacts.recipient_id, userB)),
			and(eq(contacts.requester_id, userB), eq(contacts.recipient_id, userA))
		),
		columns: { id: true, status: true }
	});

	if (existing) {
		if (existing.status !== 'accepted') {
			await db
				.update(contacts)
				.set({
					status: 'accepted',
					date_updated: new Date()
				})
				.where(eq(contacts.id, existing.id));
		}
		return;
	}

	await db.insert(contacts).values({
		requester_id: userA,
		recipient_id: userB,
		status: 'accepted'
	});
}

/**
 * Check if two users are accepted contacts
 */
export async function areContacts(userA: string, userB: string): Promise<boolean> {
	const contact = await db.query.contacts.findFirst({
		where: and(
			eq(contacts.status, 'accepted'),
			or(
				and(eq(contacts.requester_id, userA), eq(contacts.recipient_id, userB)),
				and(eq(contacts.requester_id, userB), eq(contacts.recipient_id, userA))
			)
		),
		columns: { id: true }
	});
	return !!contact;
}

export interface ContactRetentionResult {
	rowsDeleted: number;
	/** True when the batch limit was hit, so closed requests remain. */
	moreRemaining: boolean;
}

/**
 * Delete requests that closed unanswered, pending or declined, on an account
 * or not, `REQUEST_OPEN_DAYS` after they were sent. The reads above already
 * treat them as gone; this takes the stored address away. Daily, from the
 * worker. Deletion is NOT reversible. Idempotent.
 */
export async function pruneExpiredContactRequests(
	opts: { limit?: number; now?: Date } = {}
): Promise<ContactRetentionResult> {
	const limit = opts.limit ?? 5000;
	const cutoff = openSince(opts.now ?? new Date());
	const batch = await dbDirect
		.select({ id: contacts.id })
		.from(contacts)
		.where(
			and(inArray(contacts.status, ['pending', 'declined']), lt(contacts.date_created, cutoff))
		)
		.limit(limit);
	if (batch.length === 0) return { rowsDeleted: 0, moreRemaining: false };
	await dbDirect.delete(contacts).where(
		inArray(
			contacts.id,
			batch.map((r) => r.id)
		)
	);
	return { rowsDeleted: batch.length, moreRemaining: batch.length === limit };
}
