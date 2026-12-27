/**
 * The page behind the desktop app's Sign in. A form action runs before any load
 * and this route is outside the group whose writes the hook checks, so the
 * action has to refuse for itself everything the page would have.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';

const signDeviceCode = vi.fn();
let termsDue = false;
vi.mock('#lib/server/device-sign-in/code.ts', () => ({
	signDeviceCode: (...a: unknown[]) => signDeviceCode(...a)
}));
vi.mock('#lib/server/mcp/device-enrolment.ts', () => ({ DEVICE_NAME_MAX: 255 }));
vi.mock('#lib/server/legal/gate.ts', () => ({ mustAcceptTerms: () => termsDue }));

const { actions, load } = await import('../+page.server');

const CHALLENGE = 'E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM';
const STATE = 'af0ifjsldkjaf0ifjsldkj';
const PATH = `/connect-device?port=49152&challenge=${CHALLENGE}&state=${STATE}&name=laptop-1`;
const alex = { id: 'user-1', email: 'alex@example.com', is_approved: true };
const allowed = { decision: 'allow', name: 'Home laptop' };

function event(
	fields: Record<string, string>,
	locals: Record<string, unknown> = {},
	path = PATH
): never {
	const url = new URL(path, 'http://localhost');
	return {
		url,
		locals: { user: alex, adminUser: null, ...locals },
		request: new Request(url, { method: 'POST', body: new URLSearchParams(fields) })
	} as never;
}

async function answer(fields: Record<string, string>, locals = {}, path = PATH) {
	try {
		return { result: await actions.default(event(fields, locals, path)) };
	} catch (thrown) {
		return { thrown };
	}
}

beforeEach(() => {
	termsDue = false;
	signDeviceCode.mockReset().mockReturnValue('the.code');
});

describe('allowing a computer', () => {
	it('sends a code to the app, for the name the person gave', async () => {
		const { result } = await answer(allowed);
		expect(signDeviceCode).toHaveBeenCalledWith({
			userId: 'user-1',
			name: 'Home laptop',
			challenge: CHALLENGE
		});
		expect(result).toEqual({
			returnTo: `http://127.0.0.1:49152/?code=the.code&state=${STATE}`
		});
	});

	it('tells the app no on anything but Allow', async () => {
		for (const decision of ['deny', '']) {
			const { result } = await answer({ ...allowed, decision });
			expect(result).toEqual({
				returnTo: `http://127.0.0.1:49152/?error=access_denied&state=${STATE}`
			});
		}
		expect(signDeviceCode).not.toHaveBeenCalled();
	});

	it('asks for a name, and refuses a link the app did not make', async () => {
		expect((await answer({ ...allowed, name: ' ' })).result).toMatchObject({ status: 400 });
		expect((await answer(allowed, {}, '/connect-device')).result).toMatchObject({ status: 400 });
		expect(signDeviceCode).not.toHaveBeenCalled();
	});

	it.each([
		['someone signed out', { user: null }, { status: 302 }],
		[
			'a suspended account',
			{ user: { ...alex, suspended_at: new Date() } },
			{ location: '/suspended' }
		],
		['an admin in someone’s account', { adminUser: { id: 'admin' } }, { status: 403 }]
	])('is not for %s', async (_who, locals, thrown) => {
		expect((await answer(allowed, locals)).thrown).toMatchObject(thrown);
		expect(signDeviceCode).not.toHaveBeenCalled();
	});

	it('waits for the terms', async () => {
		termsDue = true;
		expect((await answer(allowed)).thrown).toMatchObject({
			location: `/accept-terms?redirect=${encodeURIComponent(PATH)}`
		});
	});
});

describe('the page', () => {
	it('comes back here after signing in', () => {
		expect(() => load(event({}, { user: null }))).toThrow(
			expect.objectContaining({ location: `/login?redirect=${encodeURIComponent(PATH)}` })
		);
	});

	it('suggests the name the app gave, and has none for a broken link', () => {
		expect(load(event({}))).toEqual({ email: 'alex@example.com', deviceName: 'laptop-1' });
		expect(load(event({}, {}, '/connect-device?port=22'))).toMatchObject({ deviceName: null });
	});
});
