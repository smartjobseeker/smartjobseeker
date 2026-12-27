/**
 * Expire and deactivate demo links past their TTL (or revoked).
 *
 * Safety-first: this cuts off the demo user's access — drops their sessions
 * (forces logout), removes their device shares (stops scraping on the host's
 * devices), de-approves the account (blocks the API), revokes the device and
 * connected-app keys it made, then flips the link to `expired`. Hard-deleting the
 * demo user + cloned data is a deliberate follow-up (no tested cascade for
 * profiles yet); deactivation is what matters for protecting the host's devices
 * and credits.
 *
 * ## What stops the spend
 *
 * Cutting access is not the same as cutting spend. The matcher works off
 * PROFILES, so a demo nobody could log into any more went on being scored
 * for six weeks (preview, 2026-09-08: 899 LLM calls and 12.3M input tokens in
 * eight days). De-approving the account is what stops that now: the matcher
 * cycle, the scheduler and the nightly picks all ask
 * `account/spend-eligibility.ts`, which refuses an account that is not
 * approved. This sweep used to switch the profile's "community" matching off
 * as well; that setting is gone since 2026-12-12 (jobs/job-access.ts).
 *
 * Run periodically from the worker. Idempotent.
 */

import { and, eq, inArray, lte, ne, or } from 'drizzle-orm';
import { dbDirect as db } from '#lib/server/db/index.ts';
import {
	api_keys,
	credential_shares,
	demo_links,
	device_shares,
	mcp_keys,
	sessions,
	users
} from '#lib/server/db/schema.ts';
import { endDeviceUse } from '#lib/server/device-use.ts';

export interface DemoCleanupResult {
	linksExpired: number;
	usersDeactivated: number;
}

/**
 * Shut these demo accounts out: for the sweep below, and for a link that is
 * revoked, which does not wait for it (SEC-044). Returns how many there were.
 */
export async function cutOffDemoUsers(demoUserIds: string[]): Promise<number> {
	if (demoUserIds.length === 0) return 0;

	// Force logout + stop scraping + block API for the minted demo users.
	await db.delete(sessions).where(inArray(sessions.userId, demoUserIds));
	const unshared = await db
		.delete(device_shares)
		.where(inArray(device_shares.shared_with, demoUserIds))
		.returning({ apiKeyId: device_shares.api_key_id, userId: device_shares.shared_with });
	await db.delete(credential_shares).where(inArray(credential_shares.shared_with, demoUserIds));
	const res = await db
		.update(users)
		.set({ is_approved: false })
		// Guard with is_demo so we never touch a real account by accident.
		.where(and(inArray(users.id, demoUserIds), eq(users.is_demo, true)));
	// And the keys the demo account made while it could: a device key and a
	// connected-app key authenticate on a bearer token and never see the
	// session that was just dropped. Guarded on is_demo like the rest.
	const demoUsers = db
		.select({ id: users.id })
		.from(users)
		.where(and(inArray(users.id, demoUserIds), eq(users.is_demo, true)));
	await db.update(api_keys).set({ revoked: true }).where(inArray(api_keys.user_id, demoUsers));
	await db.update(mcp_keys).set({ revoked: true }).where(inArray(mcp_keys.user_id, demoUsers));

	// What they had waiting or open on a device ends with it. Last, since it
	// asks other services, which may be slow.
	for (const { apiKeyId, userId } of unshared) await endDeviceUse(apiKeyId, userId);
	return res.rowCount ?? 0;
}

export async function cleanupExpiredDemoLinks(): Promise<DemoCleanupResult> {
	// Links that should no longer grant access: still 'active' but past TTL, or
	// 'revoked' (the admin pulled it) and not yet reaped.
	const stale = await db.query.demo_links.findMany({
		where: or(
			and(eq(demo_links.status, 'active'), lte(demo_links.expires_at, new Date())),
			eq(demo_links.status, 'revoked')
		)
	});
	if (stale.length === 0) return { linksExpired: 0, usersDeactivated: 0 };

	const demoUserIds = stale.map((l) => l.demo_user_id).filter((id): id is string => id !== null);

	const usersDeactivated = await cutOffDemoUsers(demoUserIds);

	// Mark revoked links that were already expired-by-time as 'expired' too, and
	// flip the time-expired actives. (ne avoids rewriting already-expired rows.)
	const res = await db
		.update(demo_links)
		.set({ status: 'expired' })
		.where(
			and(
				inArray(
					demo_links.id,
					stale.map((l) => l.id)
				),
				ne(demo_links.status, 'expired')
			)
		);

	return { linksExpired: res.rowCount ?? 0, usersDeactivated };
}
