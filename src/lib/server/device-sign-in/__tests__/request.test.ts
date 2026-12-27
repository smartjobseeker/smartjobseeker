/** The link the desktop app opens: what it may ask, and where the answer can go. */
import { describe, expect, it, vi } from 'vitest';

vi.mock('#lib/server/mcp/device-enrolment.ts', () => ({ DEVICE_NAME_MAX: 255 }));

const { answerUrl, cleanDeviceName, readDeviceSignInRequest } = await import('../request');

const CHALLENGE = 'E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM';
const STATE = 'af0ifjsldkjaf0ifjsldkj';
const LINK = { port: '49152', challenge: CHALLENGE, state: STATE, name: 'Home laptop' };

const read = (over: Record<string, string> = {}) =>
	readDeviceSignInRequest(new URLSearchParams({ ...LINK, ...over }));

describe('readDeviceSignInRequest', () => {
	it('reads what the app asked', () => {
		expect(read()).toEqual({
			port: 49152,
			challenge: CHALLENGE,
			state: STATE,
			name: 'Home laptop'
		});
	});

	it.each([
		['no port', { port: '' }],
		['a system port', { port: '80' }],
		['the last of the system ports', { port: '1023' }],
		['a port that does not exist', { port: '70000' }],
		['a host in place of a port', { port: '1@evil.example' }],
		['a port with more behind it', { port: '49152/x' }],
		['no challenge', { challenge: '' }],
		['a challenge that is not one', { challenge: 'short' }],
		['no state', { state: '' }],
		['a state with other characters', { state: `${STATE}&code=x` }]
	])('refuses %s', (_what, over) => {
		expect(read(over)).toBeNull();
	});

	it('refuses a link that says something twice', () => {
		const params = new URLSearchParams(LINK);
		params.append('port', '50000');
		expect(readDeviceSignInRequest(params)).toBeNull();
	});

	it('has a name for a computer without one', () => {
		expect(read({ name: '  ' })?.name).toBe('My computer');
	});
});

describe('cleanDeviceName', () => {
	it('keeps one trimmed line that fits the column', () => {
		expect(cleanDeviceName('  Home\n laptop\u202e ')).toBe('Home laptop');
		expect(cleanDeviceName('x'.repeat(300))).toHaveLength(255);
		expect(cleanDeviceName(null)).toBe('');
	});
});

describe('answerUrl', () => {
	it('only ever leads to the port on this computer', () => {
		const url = new URL(answerUrl(read()!, { code: 'a.b' }));
		expect(url.origin).toBe('http://127.0.0.1:49152');
		expect(Object.fromEntries(url.searchParams)).toEqual({ code: 'a.b', state: STATE });
	});
});
