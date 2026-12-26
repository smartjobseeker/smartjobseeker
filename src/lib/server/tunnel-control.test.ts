/**
 * The tunnel server's control endpoints act on a device for whoever calls
 * them, so it has to know the app from anyone else who can reach its port.
 * Both ends derive the same token from the auth secret; these pin that
 * derivation and what happens without one.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { getEnv } from '#lib/tools/get-env.ts';
import {
	endDeviceTurn,
	isTunnelControlCaller,
	TUNNEL_CONTROL_HEADER,
	TUNNEL_PROFILE_HEADER,
	TUNNEL_USER_HEADER,
	tunnelControlFetch,
	tunnelControlFetchAs,
	tunnelControlToken,
	tunnelControlUrl
} from './tunnel-control';

let secret = '';

beforeEach(() => {
	secret = 'an-auth-secret-of-reasonable-length';
	vi.mocked(getEnv).mockImplementation(((key: string, fallback = '') =>
		key === 'SJS_AUTH_SECRET' ? secret : fallback) as typeof getEnv);
});

afterEach(() => {
	vi.unstubAllGlobals();
});

describe('tunnelControlToken', () => {
	it('is the same on both ends, and not the secret', () => {
		const token = tunnelControlToken();
		expect(token).toMatch(/^[0-9a-f]{64}$/);
		expect(token).toBe(tunnelControlToken());
		expect(token).not.toContain(secret);
	});

	it('changes with the secret', () => {
		const before = tunnelControlToken();
		secret = 'another-secret';
		expect(tunnelControlToken()).not.toBe(before);
	});

	it('does not exist without a secret', () => {
		secret = '';
		expect(tunnelControlToken()).toBeNull();
	});
});

describe('isTunnelControlCaller', () => {
	it('recognises the token', () => {
		expect(isTunnelControlCaller(tunnelControlToken())).toBe(true);
	});

	it('refuses anything else', () => {
		const token = tunnelControlToken() as string;
		for (const presented of [
			undefined,
			null,
			'',
			'x',
			token.slice(0, -1),
			`${token}0`,
			token.toUpperCase(),
			[token]
		]) {
			expect(isTunnelControlCaller(presented)).toBe(false);
		}
	});

	// Fail-closed: no secret means no caller is the app, not that everyone is.
	it('refuses everyone when there is no secret to derive a token from', () => {
		const token = tunnelControlToken() as string;
		secret = '';
		expect(isTunnelControlCaller(token)).toBe(false);
		expect(isTunnelControlCaller('')).toBe(false);
	});
});

describe('tunnelControlFetch', () => {
	it('sends the token to the tunnel server, with the caller’s own options', async () => {
		const fetchMock = vi.fn(async (_url: string, _init?: RequestInit) => new Response('{}'));
		vi.stubGlobal('fetch', fetchMock);

		await tunnelControlFetch('/vnc-token/7', {
			method: 'POST',
			headers: { 'Content-Type': 'application/json' }
		});

		const [url, init] = fetchMock.mock.calls[0];
		expect(url).toBe(tunnelControlUrl('/vnc-token/7'));
		expect(init?.method).toBe('POST');
		const headers = new Headers(init?.headers);
		expect(headers.get(TUNNEL_CONTROL_HEADER)).toBe(tunnelControlToken());
		expect(headers.get('content-type')).toBe('application/json');
	});
});

describe('asking for one person', () => {
	it('names the person and the profile, and is signed as the app', async () => {
		const fetchMock = vi.fn(async (_url: string, _init?: RequestInit) => new Response('{}'));
		vi.stubGlobal('fetch', fetchMock);

		await tunnelControlFetchAs({ userId: 'user-1', profileId: 5 }, '/vnc-token/7', {
			method: 'POST'
		});
		await tunnelControlFetchAs({ userId: 'user-1' }, '/screencast/7/frame');

		const [opening, watching] = fetchMock.mock.calls.map(([, init]) => new Headers(init?.headers));
		expect(opening.get(TUNNEL_USER_HEADER)).toBe('user-1');
		expect(opening.get(TUNNEL_PROFILE_HEADER)).toBe('5');
		expect(opening.get(TUNNEL_CONTROL_HEADER)).toBe(tunnelControlToken());
		expect(watching.get(TUNNEL_USER_HEADER)).toBe('user-1');
		expect(watching.has(TUNNEL_PROFILE_HEADER)).toBe(false);
	});

	it('ends their turn without failing when the tunnel server is down', async () => {
		vi.spyOn(console, 'warn').mockImplementation(() => {});
		vi.stubGlobal(
			'fetch',
			vi.fn(async () => {
				throw new Error('connection refused');
			})
		);
		await expect(endDeviceTurn(7, 'user-1')).resolves.toBeUndefined();
	});
});
