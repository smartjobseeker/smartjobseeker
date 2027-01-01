/**
 * Take away every key of an account: its devices and its connected apps. Both
 * come in on a key of their own and never pass the sign-in, so ending sessions
 * leaves them as they were.
 */

import { eq } from 'drizzle-orm';
import { dbDirect as db } from '#lib/server/db/index.ts';
import { api_keys, mcp_keys, mcp_oauth_codes } from '#lib/server/db/schema.ts';
import { disconnectDevice } from '#lib/server/tunnel-control.ts';

/**
 * Revoke them. Answers the device keys, for `dropDevices`: a device key is
 * checked when the device connects, so one that is connected now stays usable on
 * the revoked key until it is dropped.
 */
export async function revokeKeys(userId: string): Promise<number[]> {
	const devices = await db
		.update(api_keys)
		.set({ revoked: true })
		.where(eq(api_keys.user_id, userId))
		.returning({ id: api_keys.id });
	// An app that was allowed a moment ago and has not connected yet. Before the
	// keys: one that connects right now either has its key by then, or none.
	await db.delete(mcp_oauth_codes).where(eq(mcp_oauth_codes.user_id, userId));
	await db.update(mcp_keys).set({ revoked: true }).where(eq(mcp_keys.user_id, userId));
	return devices.map((device) => device.id);
}

/** Asks the tunnel server, which may be slow: last, or not awaited. */
export async function dropDevices(ids: number[]): Promise<void> {
	for (const id of ids) await disconnectDevice(id);
}
