import { cancelWaitingRunsOn } from '#lib/server/import-tasks/cancel-waiting.ts';
import { endDeviceTurn } from '#lib/server/tunnel-control.ts';

/**
 * End what a person has on a device they may no longer use: the imports that
 * wait for it, then the one that runs and what they have open. In that order,
 * so that a waiting one does not take the place of the one that stops.
 *
 * Never throws: both halves are best effort.
 */
export async function endDeviceUse(apiKeyId: number, userId: string): Promise<void> {
	await cancelWaitingRunsOn(apiKeyId, userId);
	await endDeviceTurn(apiKeyId, userId);
}
