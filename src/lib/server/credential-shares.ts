/**
 * Another user's account on a job platform, usable on a task.
 *
 * A `credential_shares` row lets one user pick another user's
 * `platform_credentials` row (the username of an account on a job platform;
 * the server holds no platform passwords since 2026-11-14) on an import task.
 *
 * Only a demo link writes one (`demo/provision.ts`): its visitor runs on the
 * link creator's device, and the row lets the run sign in again as the
 * creator when the session there has lapsed. Until 2026-12-12 a user could
 * also share an account with a contact. That went: a person's searches run
 * under their own account on a job site, not under someone else's. Sharing a
 * device stays (`device-shares.ts`). What is left here is reading the rows
 * and removing them.
 *
 * Constraint: such an account can be used on a task ONLY in combination with
 * one of its owner's devices that is shared with the same user. That device's
 * browser is where the owner signed in, so the row is only useful there.
 *
 * Credentials are user-wide (owned via `platform_credentials.user_id`), so
 * every profile of the owner already sees the credential without a row here.
 */

import { db } from '#lib/server/db/index.ts';
import { and, desc, eq, inArray } from 'drizzle-orm';
import {
	api_keys,
	credential_shares,
	device_shares,
	platform_credentials,
	users
} from '#lib/server/db/schema.ts';
import { endDeviceTurn } from '#lib/server/tunnel-control.ts';

/** Resolve all platform_credential ids owned by a user. */
async function ownedCredentialIds(ownerId: string): Promise<number[]> {
	const creds = await db.query.platform_credentials.findMany({
		where: eq(platform_credentials.user_id, ownerId),
		columns: { id: true }
	});
	return creds.map((c) => c.id);
}

/** Resolve all api_key ids owned by a user. */
async function ownedApiKeyIds(ownerId: string): Promise<number[]> {
	const keys = await db.query.api_keys.findMany({
		where: eq(api_keys.user_id, ownerId),
		columns: { id: true }
	});
	return keys.map((k) => k.id);
}

/**
 * List credentials shared with a user (credentials they can pick on tasks).
 */
export async function listSharedCredentialsWithMe(userId: string) {
	const shares = await db.query.credential_shares.findMany({
		where: eq(credential_shares.shared_with, userId),
		columns: { id: true, date_created: true },
		with: {
			platform_credential: {
				columns: {
					id: true,
					username: true,
					platform_id: true,
					user_id: true
				},
				with: {
					job_platform: { columns: { id: true, name: true } }
				}
			}
		},
		orderBy: desc(credential_shares.date_created)
	});

	const ownerIds = [...new Set(shares.map((s) => s.platform_credential.user_id))];
	const owners =
		ownerIds.length > 0
			? await db.query.users.findMany({
					where: inArray(users.id, ownerIds),
					columns: { id: true, name: true, email: true }
				})
			: [];
	const ownerMap = new Map(owners.map((o) => [o.id, o]));

	return shares.map((s) => {
		const ownerUserId = s.platform_credential.user_id;
		const owner = ownerMap.get(ownerUserId) ?? null;
		return {
			id: s.id,
			date_created: s.date_created,
			platform_credential: {
				id: s.platform_credential.id,
				username: s.platform_credential.username,
				platform_id: s.platform_credential.platform_id,
				platform: s.platform_credential.job_platform,
				owner_user_id: ownerUserId,
				owner
			}
		};
	});
}

/**
 * Check whether a user can use this credential on a task — owns it
 * directly, or it's been shared with them.
 */
export async function hasCredentialAccess(
	platformCredentialId: number,
	userId: string
): Promise<boolean> {
	const owned = await db.query.platform_credentials.findFirst({
		where: and(
			eq(platform_credentials.id, platformCredentialId),
			eq(platform_credentials.user_id, userId)
		),
		columns: { id: true }
	});
	if (owned) return true;

	const shared = await db.query.credential_shares.findFirst({
		where: and(
			eq(credential_shares.platform_credential_id, platformCredentialId),
			eq(credential_shares.shared_with, userId)
		),
		columns: { id: true }
	});
	return !!shared;
}

/**
 * Revoke credentials `ownerId` had shared with `contactId` if no device of
 * `ownerId` remains shared with `contactId`. Called from `unshareDevice`
 * after a device share is removed — a shared credential is useless without
 * one of the owner's devices to run on, so we proactively clean up rather
 * than letting tasks silently fail validation later.
 */
export async function revokeOrphanedCredentialShares(
	ownerId: string,
	contactId: string
): Promise<number> {
	const ownerKeyIds = await ownedApiKeyIds(ownerId);
	if (ownerKeyIds.length > 0) {
		const remaining = await db.query.device_shares.findFirst({
			where: and(
				inArray(device_shares.api_key_id, ownerKeyIds),
				eq(device_shares.shared_with, contactId)
			),
			columns: { id: true }
		});
		if (remaining) return 0;
	}
	return revokeAllCredentialSharesBetween(ownerId, contactId);
}

/** Drop every credential share `ownerId` granted to `contactId`. */
export async function revokeAllCredentialSharesBetween(
	ownerId: string,
	contactId: string
): Promise<number> {
	const ids = await ownedCredentialIds(ownerId);
	if (ids.length === 0) return 0;
	const result = await db
		.delete(credential_shares)
		.where(
			and(
				inArray(credential_shares.platform_credential_id, ids),
				eq(credential_shares.shared_with, contactId)
			)
		);
	return result.rowCount ?? 0;
}

/** Unshare these devices from a user, and close what they have open on one. */
async function endDeviceShares(apiKeyIds: number[], userId: string): Promise<void> {
	const ended = await db
		.delete(device_shares)
		.where(and(inArray(device_shares.api_key_id, apiKeyIds), eq(device_shares.shared_with, userId)))
		.returning({ apiKeyId: device_shares.api_key_id });
	await Promise.all(ended.map(({ apiKeyId }) => endDeviceTurn(apiKeyId, userId)));
}

/**
 * Drop every device + credential share between two users, in both directions.
 * Used when a contact relationship is removed.
 */
export async function revokeAllSharesBetweenContacts(userA: string, userB: string): Promise<void> {
	const [aKeys, bKeys] = await Promise.all([ownedApiKeyIds(userA), ownedApiKeyIds(userB)]);
	if (aKeys.length > 0) await endDeviceShares(aKeys, userB);
	if (bKeys.length > 0) await endDeviceShares(bKeys, userA);
	await revokeAllCredentialSharesBetween(userA, userB);
	await revokeAllCredentialSharesBetween(userB, userA);
}
