/** Which of the devices shared with the user are connected, asked for one by one: each has its own owner. */

export interface ConnectedSharedDevice {
	apiKeyId: number;
	/** It can't keep people apart, so it runs its owner's imports only. */
	ownerOnly: boolean;
}

export async function connectedSharedDevices(ids: number[]): Promise<ConnectedSharedDevice[]> {
	const found = await Promise.all(
		ids.map(async (apiKeyId) => {
			try {
				const res = await fetch(`/api/tunnel/status?apiKeyId=${apiKeyId}`);
				if (!res.ok) return null;
				const [device] = (await res.json()).devices ?? [];
				return device ? { apiKeyId, ownerOnly: !!device.ownerOnly } : null;
			} catch {
				return null;
			}
		})
	);
	return found.filter((device) => device !== null);
}
