/**
 * The devices the admin discovery run form offers: the current user's own, and
 * the ones shared with them.
 */

import { listApiKeys } from '#lib/server/auth/api-key.ts';
import { listSharedWithMe } from '#lib/server/device-shares.ts';

export interface DiscoveryDeviceOption {
	apiKeyId: number;
	apiKeyName: string;
	shared: boolean;
}

export async function loadSearchFormProbeFormData(
	userId: string
): Promise<{ devices: DiscoveryDeviceOption[] }> {
	const devices: DiscoveryDeviceOption[] = [];
	const keys = await listApiKeys(userId);
	for (const k of keys) {
		if (!k.revoked) {
			devices.push({
				apiKeyId: k.id,
				apiKeyName: k.name,
				shared: false
			});
		}
	}
	const sharedDevices = await listSharedWithMe(userId);
	for (const share of sharedDevices) {
		const ownerName = share.api_key.owner?.name || share.api_key.owner?.email || 'Unknown';
		devices.push({
			apiKeyId: share.api_key.id,
			apiKeyName: `${share.api_key.name} (${ownerName})`,
			shared: true
		});
	}

	return { devices };
}
