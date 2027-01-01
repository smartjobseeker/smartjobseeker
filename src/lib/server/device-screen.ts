/**
 * Pictures of a device's screen, for the browser view of an import run and of
 * a discovery run.
 *
 * The tunnel server asks the device for one picture per request
 * (`/screencast/:id/frame`), and the page used to make that request itself,
 * every two seconds and every half second while the user steers. Each one
 * went through the reverse proxy, a session lookup and a device-access query,
 * and wrote a line to the access log: 32,000 on one afternoon (2026-12-21).
 *
 * Now the page opens one stream (`screenStream`) and the app asks the device
 * on the page's behalf, so the session and the device access are checked once
 * per stream, and a stream lasts a minute. A picture the same as the last one
 * is not sent again.
 */

import { TUNNEL_TAKEN_BACK_HEADER, tunnelControlFetchAs } from '#lib/server/tunnel-control.ts';
import { createTurns } from '#lib/server/utils/slots.ts';

/**
 * Screens one person may follow at once, and pictures they may be waiting for
 * beside those. A tab that is reloaded holds the old one for a moment.
 */
export const openScreens = createTurns(8);
export const openPictures = createTurns(3);

/** How long the device has to send a picture before the request gives up. */
const FRAME_TIMEOUT_MS = 10_000;

/** How often a stream asks for a picture: watching, or steering by hand. */
export const SCREEN_EVERY_MS = { watch: 2000, steer: 500 } as const;

/**
 * How long one stream lasts. Then it ends and the browser opens a new one
 * (`EventSource` does that by itself), which checks the session and the
 * device access again: a user signed out or no longer shared the device
 * stops getting pictures within this long. Polling checked both on every
 * picture, so keep this short; a reconnect a minute costs next to nothing.
 */
const STREAM_LIFETIME_MS = 60_000;

/** A comment line now and then, so nothing between gives up on a quiet stream. */
const KEEPALIVE_MS = 15_000;

/** Instead of a picture: the device's owner took the browser back from this person. */
export const TAKEN_BACK = 'taken-back';
export type DeviceFrame = Buffer | typeof TAKEN_BACK | null;

/**
 * One picture of the device's screen as JPEG, or null when there is none for
 * this person: no device connected, nothing of theirs open on it, or it did
 * not answer in time. Throws when the tunnel
 * server cannot be reached.
 */
export async function fetchDeviceFrame(
	apiKeyId: number,
	userId: string,
	signal?: AbortSignal
): Promise<DeviceFrame> {
	const timeout = AbortSignal.timeout(FRAME_TIMEOUT_MS);
	const upstream = await tunnelControlFetchAs({ userId }, `/screencast/${apiKeyId}/frame`, {
		signal: signal ? AbortSignal.any([signal, timeout]) : timeout
	});
	if (upstream.headers.has(TUNNEL_TAKEN_BACK_HEADER)) return TAKEN_BACK;
	if (upstream.status === 204 || !upstream.ok) return null;
	return Buffer.from(await upstream.arrayBuffer());
}

/** A wait that ends early when `signal` aborts. */
function pause(ms: number, signal: AbortSignal): Promise<void> {
	return new Promise((done) => {
		if (signal.aborted || ms <= 0) return done();
		const timer = setTimeout(finish, ms);
		function finish() {
			clearTimeout(timer);
			signal.removeEventListener('abort', finish);
			done();
		}
		signal.addEventListener('abort', finish);
	});
}

export interface ScreenStreamOptions {
	everyMs: number;
	lifetimeMs?: number;
	keepaliveMs?: number;
	/** Called once, when the stream is over, whoever ended it. */
	onEnd?: () => void;
	fetchFrame?: (apiKeyId: number, userId: string, signal: AbortSignal) => Promise<DeviceFrame>;
}

/**
 * Server-sent events carrying the device's screen: each `data:` line is one
 * JPEG in base64. The caller has checked who may watch this device.
 *
 * Asks the device once per `everyMs`, counted from the start of the last ask,
 * so a slow device is asked as soon as it has answered and never twice at
 * once. Skips a turn while the browser has yet to take the last picture, so a
 * slow connection gets fewer pictures instead of a growing queue of old ones.
 * Says so (`event: nothing`) when there is nothing to show, so the page can
 * take the last picture away: twice in a row, as a slow device misses one. Its
 * data is `taken-back` when the device's owner took the browser back.
 * Stops asking as soon as the browser goes away.
 */
export function screenStream(
	apiKeyId: number,
	userId: string,
	{
		everyMs,
		lifetimeMs = STREAM_LIFETIME_MS,
		keepaliveMs = KEEPALIVE_MS,
		onEnd,
		fetchFrame = fetchDeviceFrame
	}: ScreenStreamOptions
): ReadableStream<Uint8Array> {
	const encoder = new TextEncoder();
	const gone = new AbortController();
	let open = true;

	return new ReadableStream<Uint8Array>({
		async start(controller) {
			let sentAt = Date.now();
			const send = (text: string) => {
				if (!open) return;
				try {
					controller.enqueue(encoder.encode(text));
					sentAt = Date.now();
				} catch {
					open = false;
				}
			};

			// Reconnect a second after the stream ends, not the default three.
			send('retry: 1000\n\n');

			const endAt = Date.now() + lifetimeMs;
			let last: Buffer | null = null;
			let missed = 0;
			while (open && Date.now() < endAt) {
				const began = Date.now();
				if (last && (controller.desiredSize ?? 0) <= 0) {
					await pause(everyMs, gone.signal);
					continue;
				}
				let frame: Buffer | null = null;
				let why = '';
				try {
					const answer = await fetchFrame(apiKeyId, userId, gone.signal);
					if (answer === TAKEN_BACK) why = answer;
					else frame = answer;
					missed = frame ? 0 : missed + 1;
				} catch {
					// The tunnel server is down or restarting: ask again next time.
				}
				if (frame && !(last && last.equals(frame))) {
					last = frame;
					send(`data: ${frame.toString('base64')}\n\n`);
				} else if (missed === 2) {
					last = null;
					send(`event: nothing\ndata: ${why}\n\n`);
				} else if (Date.now() - sentAt >= keepaliveMs) {
					send(': still here\n\n');
				}
				await pause(everyMs - (Date.now() - began), gone.signal);
			}

			onEnd?.();
			if (open) {
				open = false;
				controller.close();
			}
		},
		cancel() {
			open = false;
			gone.abort();
		}
	});
}
