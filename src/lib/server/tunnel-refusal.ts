import { error, json } from '@sveltejs/kit';
import { tunnelRefusalStatus } from '#lib/server/tunnel-control.ts';

/**
 * The app's answer when the tunnel server refuses to open the browser. Somebody
 * who can end what is in their way is told so (`takeOver`), which the page needs
 * next to the message, with which import that is and whether it is their `own`,
 * so that one is an answer and not an error.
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
		own?: boolean;
	};
	const status = tunnelRefusalStatus(res.status, otherwise.status);
	const message = data.error || otherwise.message;
	if (!data.takeOver) error(status, message);
	const { takeOver, runId, own } = data;
	return json({ message, takeOver, runId, own, apiKeyId }, { status });
}
