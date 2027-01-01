/**
 * Device sharing service — share tunnel devices (API keys) with contacts.
 *
 * Devices are owned by users (via `api_keys.user_id`); ownership checks
 * are a direct comparison rather than a profile traversal.
 */

import { db } from '#lib/server/db/index.ts';
import { and, desc, eq, gt, inArray, like, or, sql } from 'drizzle-orm';
import { api_keys, device_shares, users, verifications } from '#lib/server/db/schema.ts';
import { areContacts, ensureAcceptedContact } from '#lib/server/contacts.ts';
import { createNotification } from '#lib/server/notifications.ts';
import { endDeviceUse } from '#lib/server/device-use.ts';
import { randomBytes } from 'node:crypto';

/**
 * Share a device with a user (must be an accepted contact).
 */
export async function shareDevice(
	apiKeyId: number,
	ownerId: string,
	sharedWithUserId: string
): Promise<{ success: boolean; error?: string }> {
	const apiKey = await db.query.api_keys.findFirst({
		where: and(
			eq(api_keys.id, apiKeyId),
			eq(api_keys.user_id, ownerId),
			eq(api_keys.revoked, false)
		),
		columns: { id: true }
	});

	if (!apiKey) {
		return { success: false, error: 'Device not found' };
	}

	if (!(await areContacts(ownerId, sharedWithUserId))) {
		return {
			success: false,
			error: 'You can only share devices with your contacts'
		};
	}

	return insertDeviceShare(apiKeyId, ownerId, sharedWithUserId);
}

/**
 * Grant a device share without the contact gate.
 *
 * This is the bare write (ownership + duplicate check, insert, notify) that
 * `shareDevice()` delegates to after its `areContacts()` check. It exists as a
 * separate export so authorization can come from elsewhere — e.g. a single-use
 * device-invite link, where the link itself is the owner's consent and there is
 * no pre-existing contact relationship. Callers that bypass `shareDevice()` are
 * responsible for establishing that authorization (and, where appropriate, the
 * accepted-contact row) before calling this.
 */
export async function insertDeviceShare(
	apiKeyId: number,
	ownerId: string,
	sharedWithUserId: string
): Promise<{ success: boolean; error?: string }> {
	const apiKey = await db.query.api_keys.findFirst({
		where: and(
			eq(api_keys.id, apiKeyId),
			eq(api_keys.user_id, ownerId),
			eq(api_keys.revoked, false)
		),
		columns: { id: true }
	});

	if (!apiKey) {
		return { success: false, error: 'Device not found' };
	}

	const existing = await db.query.device_shares.findFirst({
		where: and(
			eq(device_shares.api_key_id, apiKeyId),
			eq(device_shares.shared_with, sharedWithUserId)
		)
	});

	if (existing) {
		return {
			success: false,
			error: 'Device is already shared with this contact'
		};
	}

	await db.insert(device_shares).values({
		api_key_id: apiKeyId,
		shared_with: sharedWithUserId
	});

	const ownerUser = await db.query.users.findFirst({
		where: eq(users.id, ownerId),
		columns: { name: true, email: true }
	});
	const ownerName = ownerUser?.name || ownerUser?.email || 'Someone';
	await createNotification({
		userId: sharedWithUserId,
		type: 'device_share',
		title: `${ownerName} shared a device with you`,
		link: '/jobs/import/devices'
	}).catch(() => {});

	return { success: true };
}

/**
 * Unshare a device from a user.
 */
export async function unshareDevice(
	apiKeyId: number,
	ownerId: string,
	sharedWithUserId: string
): Promise<boolean> {
	const apiKey = await db.query.api_keys.findFirst({
		where: and(eq(api_keys.id, apiKeyId), eq(api_keys.user_id, ownerId)),
		columns: { id: true }
	});

	if (!apiKey) return false;

	const result = await db
		.delete(device_shares)
		.where(
			and(eq(device_shares.api_key_id, apiKeyId), eq(device_shares.shared_with, sharedWithUserId))
		);

	if ((result.rowCount ?? 0) > 0) {
		await endDeviceUse(apiKeyId, sharedWithUserId);

		// The sharee's tasks that were pinned to this device go back to
		// "pick a device for me". The pin outlived the share, and a scheduled
		// run took it without asking whether the share was still there.
		await unpinTasksFromDevice(apiKeyId, sharedWithUserId);
	}

	return (result.rowCount ?? 0) > 0;
}

/**
 * Clear a device from the tasks of one user's profiles. The run-time check in
 * the worker (`resolveRunDevice`) ignores a pin its owner may no longer use,
 * so this is the tidy half: the task page then shows what will happen.
 */
export async function unpinTasksFromDevice(apiKeyId: number, userId: string): Promise<number> {
	const result = await db.execute(sql`
		UPDATE search_tasks SET sjsbrowser_api_key = NULL
		WHERE sjsbrowser_api_key = ${apiKeyId}
		  AND profile_id IN (SELECT id FROM profiles WHERE user_id = ${userId})
	`);
	return result.rowCount ?? 0;
}

/** List shares for a specific device (who it's shared with). */
/**
 * Who a device is shared with, for its owner.
 *
 * `ownerId` is who is asking. The list is names, addresses and pictures of
 * other people, so it is the owner's alone: for anyone else, and for a device
 * that does not exist, it is empty. It used to take the device id on its own,
 * and the endpoint passed whatever number the caller sent.
 */
export async function listDeviceShares(apiKeyId: number, ownerId: string) {
	const owned = await db.query.api_keys.findFirst({
		where: and(eq(api_keys.id, apiKeyId), eq(api_keys.user_id, ownerId)),
		columns: { id: true }
	});
	if (!owned) return [];

	return db.query.device_shares.findMany({
		where: eq(device_shares.api_key_id, apiKeyId),
		columns: {
			id: true,
			date_created: true
		},
		with: {
			user: { columns: { id: true, name: true, email: true, image: true } }
		},
		orderBy: desc(device_shares.date_created)
	});
}

/**
 * List devices shared with a user (devices they can use from contacts).
 *
 * Deliberately without the key. A contact uses a shared device through the
 * import flow, which goes via the owner's device — they never configure a
 * tunnel client themselves, so there is nothing here for a key to be for. It
 * used to be selected and returned anyway, and every one of this function's
 * five callers dropped it: the devices page explicitly, the other four by never
 * looking. That is a device credential travelling to someone who isn't its
 * owner for no reason, which is worth not doing even when nobody reads it.
 */
export async function listSharedWithMe(userId: string) {
	const shares = await db.query.device_shares.findMany({
		where: eq(device_shares.shared_with, userId),
		columns: {
			id: true,
			date_created: true
		},
		with: {
			api_key: {
				columns: {
					id: true,
					name: true,
					user_id: true
				}
			}
		},
		orderBy: desc(device_shares.date_created)
	});

	const ownerIds = [...new Set(shares.map((s) => s.api_key.user_id))];
	const owners =
		ownerIds.length > 0
			? await db.query.users.findMany({
					where: inArray(users.id, ownerIds),
					columns: { id: true, name: true, email: true }
				})
			: [];
	const ownerMap = new Map(owners.map((o) => [o.id, o]));

	return shares.map((s) => {
		const owner = ownerMap.get(s.api_key.user_id) ?? null;
		return {
			id: s.id,
			date_created: s.date_created,
			api_key: {
				id: s.api_key.id,
				name: s.api_key.name,
				owner
			}
		};
	});
}

/**
 * List the current user's own (non-revoked) devices that they've shared out,
 * keyed by the contact they're shared with. Used on the contacts page to show
 * which devices you've shared with each contact.
 */
export async function listDevicesSharedByMe(
	ownerId: string
): Promise<Record<string, { id: number; name: string }[]>> {
	const ownDevices = await db.query.api_keys.findMany({
		where: and(eq(api_keys.user_id, ownerId), eq(api_keys.revoked, false)),
		columns: { id: true, name: true }
	});
	if (ownDevices.length === 0) return {};

	const deviceMap = new Map(ownDevices.map((d) => [d.id, d]));
	const shares = await db.query.device_shares.findMany({
		where: inArray(
			device_shares.api_key_id,
			ownDevices.map((d) => d.id)
		),
		columns: { api_key_id: true, shared_with: true }
	});

	const byContact: Record<string, { id: number; name: string }[]> = {};
	for (const s of shares) {
		const device = deviceMap.get(s.api_key_id);
		if (!device) continue;
		(byContact[s.shared_with] ??= []).push({
			id: device.id,
			name: device.name
		});
	}
	return byContact;
}

/**
 * Check if a user has access to a device (either owns it or it's shared with them).
 */
export async function hasDeviceAccess(apiKeyId: number, userId: string): Promise<boolean> {
	const owned = await db.query.api_keys.findFirst({
		where: and(
			eq(api_keys.id, apiKeyId),
			eq(api_keys.user_id, userId),
			eq(api_keys.revoked, false)
		),
		columns: { id: true }
	});
	if (owned) return true;

	const shared = await db.query.device_shares.findFirst({
		where: and(eq(device_shares.api_key_id, apiKeyId), eq(device_shares.shared_with, userId)),
		columns: { id: true }
	});

	return !!shared;
}

// --- Device invite links -------------------------------------------------
//
// A one-link onboarding for non-self-hosters: the owner mints a short-lived,
// single-use link that, when accepted, makes the recipient an accepted contact
// AND shares the device with them in one step — no prior contact handshake.
// The link itself is the owner's consent, so acceptance bypasses the
// `areContacts()` gate via `insertDeviceShare()`.
//
// Stored in the existing `verifications` table (same mechanism as email
// signup invites): `identifier = "device-invite:<token>"`, `value` = the JSON
// payload below. `value` is varchar(255), so the payload is kept compact.

const DEVICE_INVITE_TTL_MS = 7 * 24 * 60 * 60 * 1000; // 7 days
const DEVICE_INVITE_PREFIX = 'device-invite:';

interface DeviceInvitePayload {
	token: string;
	kind: 'device-share';
	inviterId: string;
	apiKeyId: number;
}

function readInvite(value: string): DeviceInvitePayload | null {
	try {
		const payload = JSON.parse(value) as DeviceInvitePayload;
		return payload.kind === 'device-share' ? payload : null;
	} catch {
		return null;
	}
}

/** Mint a single-use device-invite link. Caller must own the device. */
export async function createDeviceInvite(
	apiKeyId: number,
	ownerId: string
): Promise<{ success: boolean; token?: string; error?: string }> {
	const apiKey = await db.query.api_keys.findFirst({
		where: and(
			eq(api_keys.id, apiKeyId),
			eq(api_keys.user_id, ownerId),
			eq(api_keys.revoked, false)
		),
		columns: { id: true }
	});
	if (!apiKey) {
		return { success: false, error: 'Device not found' };
	}

	const token = randomBytes(24).toString('hex');
	const payload: DeviceInvitePayload = {
		token,
		kind: 'device-share',
		inviterId: ownerId,
		apiKeyId
	};
	const now = new Date();
	await db.insert(verifications).values({
		id: crypto.randomUUID(),
		identifier: `${DEVICE_INVITE_PREFIX}${token}`,
		value: JSON.stringify(payload),
		expiresAt: new Date(now.getTime() + DEVICE_INVITE_TTL_MS),
		createdAt: now,
		updatedAt: now
	});

	return { success: true, token };
}

export interface DeviceInviteInfo {
	inviterId: string;
	apiKeyId: number;
	inviterName: string;
	deviceName: string;
}

/** Resolve a device-invite token to its (unexpired, valid) details, or null. */
export async function getDeviceInvite(token: string): Promise<DeviceInviteInfo | null> {
	const row = await db.query.verifications.findFirst({
		where: and(
			eq(verifications.identifier, `${DEVICE_INVITE_PREFIX}${token}`),
			gt(verifications.expiresAt, new Date())
		)
	});
	const payload = row && readInvite(row.value);
	if (!payload) return null;

	const [inviter, device] = await Promise.all([
		db.query.users.findFirst({
			where: eq(users.id, payload.inviterId),
			columns: { name: true, email: true }
		}),
		db.query.api_keys.findFirst({
			where: eq(api_keys.id, payload.apiKeyId),
			columns: { name: true }
		})
	]);

	return {
		inviterId: payload.inviterId,
		apiKeyId: payload.apiKeyId,
		inviterName: inviter?.name || inviter?.email || 'Someone',
		deviceName: device?.name || 'a device'
	};
}

/**
 * A device invite taken out of circulation.
 *
 * With the link still live until the share exists, several requests at once
 * could each get one from a single invite, and the logged-out path would make
 * as many accounts. So both paths claim the link before they do anything, and
 * put it back if nothing came of it.
 */
export interface ClaimedDeviceInvite {
	inviterId: string;
	apiKeyId: number;
	expiresAt: Date;
	/** Make the link usable again, exactly as it was. */
	putBack: () => Promise<void>;
}

/** Take a device invite out of circulation: one caller gets it, the rest get null. */
export async function claimDeviceInvite(token: string): Promise<ClaimedDeviceInvite | null> {
	const [row] = await db
		.delete(verifications)
		.where(
			and(
				eq(verifications.identifier, `${DEVICE_INVITE_PREFIX}${token}`),
				gt(verifications.expiresAt, new Date())
			)
		)
		.returning();
	const payload = row && readInvite(row.value);
	if (!payload) return null;

	return {
		inviterId: payload.inviterId,
		apiKeyId: payload.apiKeyId,
		expiresAt: row.expiresAt,
		putBack: async () => {
			await db.insert(verifications).values(row).onConflictDoNothing();
		}
	};
}

// --- An invite taken up by a new account -----------------------------------
//
// The account was made for an address somebody typed, so until that address is
// confirmed the invite is kept with the account and nothing is shared. Until then
// its sender sees an invite that was used and waits, and can still cancel it, for
// as long as the link itself would have worked. They see the same when the
// address had an account already, where nothing will come of it: the difference
// would tell them which addresses have one (SEC-119).

const HELD_INVITE_PREFIX = 'device-invite-held:';

/** Keep a claimed invite for the account that was just made with it, or for nobody. */
export async function holdInvite(
	invite: Pick<ClaimedDeviceInvite, 'inviterId' | 'apiKeyId' | 'expiresAt'>,
	userId: string | null
): Promise<void> {
	const now = new Date();
	const payload: DeviceInvitePayload = {
		token: '',
		kind: 'device-share',
		inviterId: invite.inviterId,
		apiKeyId: invite.apiKeyId
	};
	await db.insert(verifications).values({
		id: crypto.randomUUID(),
		identifier: `${HELD_INVITE_PREFIX}${userId ?? `nobody:${crypto.randomUUID()}`}`,
		value: JSON.stringify(payload),
		expiresAt: invite.expiresAt,
		createdAt: now,
		updatedAt: now
	});
}

const heldBy = (userId: string) =>
	and(
		eq(verifications.identifier, `${HELD_INVITE_PREFIX}${userId}`),
		gt(verifications.expiresAt, new Date())
	);

/** Who sent the invite an account was made with, while it waits for the address. */
export async function heldInviteFrom(userId: string): Promise<string | null> {
	const row = await db.query.verifications.findFirst({ where: heldBy(userId) });
	return (row && readInvite(row.value)?.inviterId) ?? null;
}

/** The address is confirmed: share what the invite was for. */
export async function shareHeldInvite(userId: string): Promise<void> {
	const [row] = await db.delete(verifications).where(heldBy(userId)).returning();
	const invite = row && readInvite(row.value);
	if (invite) await shareClaimedDevice(invite, userId);
}

/** What `acceptDeviceInvite` does once it holds the invite: the contact and the share. */
export async function shareClaimedDevice(
	invite: Pick<ClaimedDeviceInvite, 'inviterId' | 'apiKeyId'>,
	inviteeId: string
): Promise<{ success: boolean; error?: string }> {
	if (invite.inviterId === inviteeId) {
		return { success: false, error: "You can't accept your own device invite." };
	}
	await ensureAcceptedContact(invite.inviterId, inviteeId);
	const result = await insertDeviceShare(invite.apiKeyId, invite.inviterId, inviteeId);
	// An already-existing share is fine on accept — treat as success.
	if (!result.success && result.error !== 'Device is already shared with this contact') {
		return result;
	}
	if (result.success) await tellOwner(invite, inviteeId);
	return { success: true };
}

/** An invite goes to whoever opens the link, so its owner hears who did (SEC-043). */
async function tellOwner(
	invite: Pick<ClaimedDeviceInvite, 'inviterId' | 'apiKeyId'>,
	inviteeId: string
): Promise<void> {
	try {
		const [invitee, device] = await Promise.all([
			db.query.users.findFirst({
				where: eq(users.id, inviteeId),
				columns: { name: true, email: true }
			}),
			db.query.api_keys.findFirst({
				where: eq(api_keys.id, invite.apiKeyId),
				columns: { name: true }
			})
		]);
		// With the address: a name is whatever they typed.
		const who = [invitee?.name, invitee?.email && `(${invitee.email})`].filter(Boolean).join(' ');
		await createNotification({
			userId: invite.inviterId,
			type: 'device_share',
			title: `Your invite link for "${device?.name ?? 'a device'}" was used`,
			message:
				`${who || 'Someone'} can now import jobs through it. If that is not who you sent the ` +
				`link to, take their access away under Share.`,
			link: '/jobs/import/devices'
		});
	} catch (err) {
		console.error('[device-shares] could not tell an owner their invite was used:', err);
	}
}

export interface OpenDeviceInvite {
	id: string;
	deviceName: string;
	createdAt: Date | null;
	expiresAt: Date;
	/** Somebody took it up, and has yet to confirm their address. */
	used: boolean;
}

/**
 * The invites this person sent that have given nobody access yet. Without their
 * links: a link is shown once, when it is made.
 */
export async function listOpenDeviceInvites(ownerId: string): Promise<OpenDeviceInvite[]> {
	const [rows, devices] = await Promise.all([
		db.query.verifications.findMany({
			where: and(
				or(
					like(verifications.identifier, `${DEVICE_INVITE_PREFIX}%`),
					like(verifications.identifier, `${HELD_INVITE_PREFIX}%`)
				),
				gt(verifications.expiresAt, new Date()),
				// Narrows it down; whose it is, is decided below.
				sql`position(${ownerId} in ${verifications.value}) > 0`
			),
			orderBy: desc(verifications.createdAt)
		}),
		db.query.api_keys.findMany({
			where: and(eq(api_keys.user_id, ownerId), eq(api_keys.revoked, false)),
			columns: { id: true, name: true }
		})
	]);
	const names = new Map(devices.map((device) => [device.id, device.name]));
	return rows.flatMap((row) => {
		const invite = readInvite(row.value);
		// One for a device that is gone no longer works.
		if (invite?.inviterId !== ownerId || !names.has(invite.apiKeyId)) return [];
		return {
			id: row.id,
			deviceName: names.get(invite.apiKeyId)!,
			createdAt: row.createdAt,
			expiresAt: row.expiresAt,
			used: row.identifier.startsWith(HELD_INVITE_PREFIX)
		};
	});
}

/** Take back an invite that has given nobody access yet. False when it is not there, or not theirs. */
export async function cancelDeviceInvite(id: string, ownerId: string): Promise<boolean> {
	if (!(await listOpenDeviceInvites(ownerId)).some((invite) => invite.id === id)) return false;
	const gone = await db
		.delete(verifications)
		.where(eq(verifications.id, id))
		.returning({ id: verifications.id });
	return gone.length > 0;
}

/** Whether the account that sent an invite is an admin's. */
export async function inviterIsAdmin(inviterId: string): Promise<boolean> {
	const inviter = await db.query.users.findFirst({
		where: eq(users.id, inviterId),
		columns: { is_admin: true }
	});
	return !!inviter?.is_admin;
}

/**
 * Accept a device invite for `inviteeId`: consume the link, make them an
 * accepted contact of the inviter and share the device. An already-existing
 * share is fine.
 */
export async function acceptDeviceInvite(
	token: string,
	inviteeId: string
): Promise<{ success: boolean; error?: string }> {
	const invite = await getDeviceInvite(token);
	if (!invite) {
		return {
			success: false,
			error: 'This invite link is invalid or has expired.'
		};
	}
	if (invite.inviterId === inviteeId) {
		return {
			success: false,
			error: "You can't accept your own device invite."
		};
	}

	const claimed = await claimDeviceInvite(token);
	if (!claimed) {
		return {
			success: false,
			error: 'This invite link is invalid or has expired.'
		};
	}
	try {
		const result = await shareClaimedDevice(claimed, inviteeId);
		if (!result.success) await claimed.putBack();
		return result;
	} catch (err) {
		await claimed.putBack();
		throw err;
	}
}

/** Resolve all api_key ids owned by a user. */
async function ownedApiKeyIds(ownerId: string): Promise<number[]> {
	const keys = await db.query.api_keys.findMany({
		where: eq(api_keys.user_id, ownerId),
		columns: { id: true }
	});
	return keys.map((k) => k.id);
}

/** Unshare these devices from a user, and close what they have open on one. */
async function endDeviceShares(apiKeyIds: number[], userId: string): Promise<void> {
	const ended = await db
		.delete(device_shares)
		.where(and(inArray(device_shares.api_key_id, apiKeyIds), eq(device_shares.shared_with, userId)))
		.returning({ apiKeyId: device_shares.api_key_id });
	await Promise.all(
		ended.map(async ({ apiKeyId }) => {
			await endDeviceUse(apiKeyId, userId);
			await unpinTasksFromDevice(apiKeyId, userId);
		})
	);
}

/**
 * Drop every device share between two users, in both directions.
 * Used when a contact relationship is removed.
 */
export async function revokeAllSharesBetweenContacts(userA: string, userB: string): Promise<void> {
	const [aKeys, bKeys] = await Promise.all([ownedApiKeyIds(userA), ownedApiKeyIds(userB)]);
	if (aKeys.length > 0) await endDeviceShares(aKeys, userB);
	if (bKeys.length > 0) await endDeviceShares(bKeys, userA);
}
