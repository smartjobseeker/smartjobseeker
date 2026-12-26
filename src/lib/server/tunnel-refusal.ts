import { error, json } from '@sveltejs/kit';
import { tunnelRefusalStatus } from '#lib/server/tunnel-control.ts';

/**
 * The app's answer when the tunnel server refuses to open the browser. The
 * device's owner is told what they can end to have it (`takeOver`), which the
 * page needs next to the message, with which import that is, so that one is an answer and not an error.
 */
export async function refusedToOpen(
	res: Response,
	apiKeyId: number,
	otherwise: { status: number; message: string }
): Promise<Response> {
	const data = (await res.json().catch(() => ({}))) as {
		error?: string;
		takeOver?: string;
		runId?: number;
	};
	const status = tunnelRefusalStatus(res.status, otherwise.status);
	const message = data.error || otherwise.message;
	if (!data.takeOver) error(status, message);
	return json({ message, takeOver: data.takeOver, runId: data.runId, apiKeyId }, { status });
}
