import { cancelWaitingRunsOn } from '#lib/server/import-tasks/cancel-waiting.ts';
import { endDeviceTurn } from '#lib/server/tunnel-control.ts';

/** The queue holds a command while Redis is away, for as long as that takes. */
const QUEUE_TIMEOUT_MS = 5000;

/**
 * End what a person has on a device they may no longer use: the imports that
 * wait for it, then the one that runs and what they have open. In that order,
 * so that a waiting one does not take the place of the one that stops.
 *
 * Never throws: both halves are best effort. The first gets a few seconds, as
 * a queue that does not answer must not keep the live view open.
 */
export async function endDeviceUse(apiKeyId: number, userId: string): Promise<void> {
	let timer: ReturnType<typeof setTimeout> | undefined;
	await Promise.race([
		cancelWaitingRunsOn(apiKeyId, userId),
		new Promise<void>((resolve) => {
			timer = setTimeout(resolve, QUEUE_TIMEOUT_MS);
		})
	]);
	clearTimeout(timer);
	await endDeviceTurn(apiKeyId, userId);
}
