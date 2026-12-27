/**
 * What the desktop app asks for when it opens `/connect-device`.
 *
 * The app listens on a port of its own computer and names only that port, so
 * the answer can go nowhere but there: a link someone else made leads back to
 * the computer of whoever clicks it, not to theirs.
 */

import { isCodeChallenge } from '#lib/server/mcp/oauth/secrets.ts';
import { DEVICE_NAME_MAX } from '#lib/server/mcp/device-enrolment.ts';

export interface DeviceSignInRequest {
	/** Where the app listens, on 127.0.0.1. */
	port: number;
	/** PKCE, S256: only the app that started this can trade the code. */
	challenge: string;
	/** Handed back as it came, so the app knows the answer is to its own question. */
	state: string;
	/** What the app calls this computer; the person can change it on the page. */
	name: string;
}

const STATE = /^[A-Za-z0-9_-]{16,128}$/;

/** A device name as it is kept: one line, trimmed, no longer than the column. */
export function cleanDeviceName(raw: unknown): string {
	if (typeof raw !== 'string') return '';
	return raw.replace(/\p{C}/gu, ' ').replace(/\s+/g, ' ').trim().slice(0, DEVICE_NAME_MAX).trim();
}

/** The request in this link, or null when the desktop app did not make it. */
export function readDeviceSignInRequest(params: URLSearchParams): DeviceSignInRequest | null {
	if (['port', 'challenge', 'state', 'name'].some((name) => params.getAll(name).length > 1)) {
		return null;
	}
	const rawPort = params.get('port') ?? '';
	const port = Number(rawPort);
	if (!/^\d{4,5}$/.test(rawPort) || port < 1024 || port > 65535) return null;

	const challenge = params.get('challenge') ?? '';
	const state = params.get('state') ?? '';
	if (!isCodeChallenge(challenge) || !STATE.test(state)) return null;

	return { port, challenge, state, name: cleanDeviceName(params.get('name')) || 'My computer' };
}

/** The address that carries the answer back to the app. */
export function answerUrl(
	request: DeviceSignInRequest,
	answer: { code: string } | { error: 'access_denied' }
): string {
	const query = new URLSearchParams({ ...answer, state: request.state });
	return `http://127.0.0.1:${request.port}/?${query}`;
}
