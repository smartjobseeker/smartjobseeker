/**
 * Tunnel connection status helpers.
 *
 * The tunnel registry lives in the worker process (port 9333). These helpers
 * query the worker's HTTP status endpoint and apply rules on top of that
 * data — for example, picking which device would be used by default when
 * the user starts a scrape.
 *
 * Devices are user-wide: a registered tunnel client appears under its
 * owning user's status, regardless of which profile is active.
 */

import { and, eq } from 'drizzle-orm';
import { db } from '#lib/server/db/index.ts';
import { api_keys, device_shares, users } from '#lib/server/db/schema.ts';
import { tunnelControlFetch } from '#lib/server/tunnel-control.ts';

const TUNNEL_REQUEST_TIMEOUT_MS = 2000;

export interface SjsBrowserDevice {
	apiKeyId: number;
	apiKeyName: string;
	connectedAt: string;
	lastHeartbeat: string;
	/**
	 * Running app version. sjs-browser auto-updates `src/` from the release
	 * tarball on every boot, so this moves without anyone touching the host.
	 */
	clientVersion: string;
	/**
	 * Image version — Chrome, Node, base OS, shell scripts — which moves only
	 * when the host pulls a new image. Reported separately because it can lag
	 * `clientVersion` indefinitely with no other signal: the `:latest` tag sat
	 * on v1.0.1 from 2026-07-11 while instances auto-updated their app code to
	 * v1.0.4 and reported that, so a Chrome version pin shipped in v1.0.2 was
	 * missing for a month while every readout looked current.
	 *
	 * `'unknown'` from clients older than sjs-browser v1.0.5, which did not
	 * report it. Treat unknown as "cannot tell", not as "matches".
	 */
	imageVersion?: string;
	/**
	 * Nobody but its owner is given the browser: the desktop app, or an older
	 * image, can't keep pages out of the owner's network and people out of each
	 * other's profiles.
	 */
	ownerOnly?: boolean;
	/** It runs the desktop app, not the browser image. */
	desktop?: boolean;
}

export interface SjsBrowserStatus {
	connected: boolean;
	devices: SjsBrowserDevice[];
	status?: string;
}

export interface PreferredDevice extends SjsBrowserDevice {
	isShared: boolean;
	/** Owner display name when shared; null when owned by the requesting user */
	ownerLabel: string | null;
}

/** Fetch live tunnel status for a user's own devices. */
export async function fetchUserSjsBrowserStatus(userId: string): Promise<SjsBrowserStatus> {
	try {
		const res = await tunnelControlFetch(`/status/${encodeURIComponent(userId)}`, {
			signal: AbortSignal.timeout(TUNNEL_REQUEST_TIMEOUT_MS)
		});
		if (res.ok) return await res.json();
		return { connected: false, devices: [], status: 'unavailable' };
	} catch {
		return { connected: false, devices: [], status: 'unavailable' };
	}
}

/**
 * Pick the device that would be used for scraping by default.
 *
 * Rule:
 *   1. Prefer the user's own connected devices.
 *   2. Fall back to connected devices shared with the user.
 *   3. Within each tier, sort by api_key.date_created ASC (oldest first) so
 *      the choice is stable when new devices are added.
 *
 * Returns null when no relevant device is connected.
 */
export async function getPreferredDevice(userId: string): Promise<PreferredDevice | null> {
	const ownStatus = await fetchUserSjsBrowserStatus(userId);
	if (ownStatus.devices.length > 0) {
		const ownedKeys = await db.query.api_keys.findMany({
			where: eq(api_keys.user_id, userId),
			columns: { id: true, date_created: true }
		});
		const dateMap = new Map(ownedKeys.map((k) => [k.id, k.date_created?.getTime() ?? 0]));
		const pick = [...ownStatus.devices].sort(
			(a, b) => (dateMap.get(a.apiKeyId) ?? 0) - (dateMap.get(b.apiKeyId) ?? 0)
		)[0];
		return { ...pick, isShared: false, ownerLabel: null };
	}

	const shares = await db.query.device_shares.findMany({
		where: eq(device_shares.shared_with, userId),
		columns: { id: true },
		with: {
			api_key: {
				columns: {
					id: true,
					name: true,
					user_id: true,
					date_created: true
				}
			}
		}
	});
	if (shares.length === 0) return null;

	const ownerIds = [...new Set(shares.map((s) => s.api_key.user_id))];
	const statuses = await Promise.all(
		ownerIds.map(async (uid) => [uid, await fetchUserSjsBrowserStatus(uid)] as const)
	);
	const statusByOwner = new Map(statuses);

	const candidates: Array<{ device: SjsBrowserDevice; ownerUserId: string; sortKey: number }> = [];
	for (const share of shares) {
		const status = statusByOwner.get(share.api_key.user_id);
		if (!status) continue;
		const device = status.devices.find((d) => d.apiKeyId === share.api_key.id);
		if (!device) continue;
		candidates.push({
			device,
			ownerUserId: share.api_key.user_id,
			sortKey: share.api_key.date_created?.getTime() ?? 0
		});
	}
	if (candidates.length === 0) return null;

	candidates.sort((a, b) => a.sortKey - b.sortKey);
	const pick = candidates[0];

	const owner = await db.query.users.findFirst({
		where: eq(users.id, pick.ownerUserId),
		columns: { name: true, email: true }
	});
	const ownerLabel = owner?.name || owner?.email || null;

	return { ...pick.device, isShared: true, ownerLabel };
}

/**
 * Resolve which device the dashboard should target for a tunnel request
 * (VNC, screencast, input). Returns the api_key id of a connected device the
 * user has access to, or null when nothing relevant is connected.
 *
 *   1. If the caller passed an explicit `apiKeyId`, validate access and use it.
 *   2. Otherwise auto-pick via getPreferredDevice (own first, then shared).
 */
export async function resolveTunnelDevice(
	userId: string,
	apiKeyIdRaw: string | null
): Promise<{ apiKeyId: number } | null> {
	if (apiKeyIdRaw) {
		const apiKeyId = Number.parseInt(apiKeyIdRaw, 10);
		if (!Number.isFinite(apiKeyId)) return null;
		const device = await getDeviceById(userId, apiKeyId);
		if (!device) return null;
		return { apiKeyId };
	}

	const preferred = await getPreferredDevice(userId);
	if (!preferred) return null;
	return { apiKeyId: preferred.apiKeyId };
}

/**
 * Status of a specific device by api_key id, regardless of whether it is
 * the user's preferred default. Used by the search-task UI to show the
 * device that will actually be used (the task's configured
 * `sjsbrowser_api_key`), not the user's first-connected fallback.
 *
 * Returns null if the device isn't connected or isn't owned/shared by the
 * user.
 */
export async function getDeviceById(
	userId: string,
	apiKeyId: number
): Promise<PreferredDevice | null> {
	const apiKey = await db.query.api_keys.findFirst({
		where: eq(api_keys.id, apiKeyId),
		columns: { id: true, user_id: true }
	});
	if (!apiKey) return null;

	const ownerUserId = apiKey.user_id;
	const ownedByUser = ownerUserId === userId;

	if (!ownedByUser) {
		const share = await db.query.device_shares.findFirst({
			where: and(eq(device_shares.shared_with, userId), eq(device_shares.api_key_id, apiKeyId)),
			columns: { id: true }
		});
		if (!share) return null;
	}

	const status = await fetchUserSjsBrowserStatus(ownerUserId);
	const device = status.devices.find((d) => d.apiKeyId === apiKeyId);
	if (!device) return null;

	if (ownedByUser) {
		return { ...device, isShared: false, ownerLabel: null };
	}

	const owner = await db.query.users.findFirst({
		where: eq(users.id, ownerUserId),
		columns: { name: true, email: true }
	});
	const ownerLabel = owner?.name || owner?.email || null;
	return { ...device, isShared: true, ownerLabel };
}
