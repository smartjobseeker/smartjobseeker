/**
 * Calling the tunnel server's control endpoints, and knowing who called.
 *
 * The tunnel server runs in the worker and holds every connected device. Its
 * HTTP side hands out live-view tokens, takes screenshots, sends input and
 * opens pages on a device, and it checked no caller at all: whoever could
 * reach the port could do those things to anyone's browser. The reverse proxy
 * stopped forwarding those paths, which left everything else on the box and
 * on the container network.
 *
 * The app decides who may do what to which device (`hasDeviceAccess` and the
 * routes under /api/tunnel). So the tunnel server has one caller to
 * recognise, the app, and the worker's own code. Both read the same
 * environment, and this is a value both can work out from it: a keyed hash of
 * the auth secret, so the secret itself never travels and nothing new has to
 * be configured on a box.
 *
 * Fail-closed. With no auth secret there is no token, `isTunnelControlCaller`
 * says no to everyone, and the control endpoints answer 401.
 */

import { createHmac, timingSafeEqual } from 'node:crypto';
import { getEnv } from '#lib/tools/get-env.ts';

/** The header a control request carries its token in. */
export const TUNNEL_CONTROL_HEADER = 'x-sjs-tunnel-control';

/** What the token is a hash of, besides the secret. Change it to retire every token. */
const PURPOSE = 'sjs-tunnel-control-v1';

/** The token both ends derive, or null when there is no secret to derive it from. */
export function tunnelControlToken(): string | null {
	const secret = String(getEnv('SJS_AUTH_SECRET', '') ?? '');
	if (!secret) return null;
	return createHmac('sha256', secret).update(PURPOSE).digest('hex');
}

/** Whether a request's header value is the token. Compared in constant time. */
export function isTunnelControlCaller(presented: string | string[] | undefined | null): boolean {
	const expected = tunnelControlToken();
	if (!expected || typeof presented !== 'string') return false;
	const a = Buffer.from(presented);
	const b = Buffer.from(expected);
	return a.length === b.length && timingSafeEqual(a, b);
}

/** Where the tunnel server listens, as this process reaches it. */
export function tunnelControlUrl(path: string): string {
	const host = process.env.SJS_TUNNEL_HOST || '127.0.0.1';
	const port = process.env.SJS_TUNNEL_PORT || '9333';
	return `http://${host}:${port}${path}`;
}

/** `fetch` to a control endpoint (`/status/…`, `/vnc-token/…`), signed as the app. */
export function tunnelControlFetch(path: string, init: RequestInit = {}): Promise<Response> {
	const headers = new Headers(init.headers);
	const token = tunnelControlToken();
	if (token) headers.set(TUNNEL_CONTROL_HEADER, token);
	return fetch(tunnelControlUrl(path), { ...init, headers });
}

/**
 * Tell the tunnel server to drop a device whose key was just revoked or
 * deleted. A key is checked when its device connects and not again, so the
 * connection it already has outlives the key unless it is closed here.
 *
 * Best effort and never throws: the revoke is already written, a tunnel
 * server that is down has no connection to drop, and a new connection is
 * refused at the key check either way.
 */
export async function disconnectDevice(apiKeyId: number): Promise<void> {
	try {
		await tunnelControlFetch(`/disconnect/${apiKeyId}`, {
			method: 'POST',
			signal: AbortSignal.timeout(5000)
		});
	} catch (err) {
		console.warn(`[tunnel-control] Could not drop the connection of key ${apiKeyId}:`, err);
	}
}
