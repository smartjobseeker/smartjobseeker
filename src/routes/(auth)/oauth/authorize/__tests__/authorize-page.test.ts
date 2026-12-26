/**
 * The consent page. A form action runs before any load and this route is
 * outside the group whose writes the hook checks, so the action has to refuse
 * for itself everything the page would have.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';

const createAuthorizationCode = vi.fn();
const checkAuthorizeRequest = vi.fn();
let termsDue = false;
vi.mock('#lib/server/mcp/oauth/grants.ts', () => ({
	createAuthorizationCode: (...a: unknown[]) => createAuthorizationCode(...a)
}));
vi.mock('#lib/server/mcp/oauth/authorize.ts', async () => ({
	checkAuthorizeRequest: () => checkAuthorizeRequest(),
	answerUrl: (_request: unknown, answer: Record<string, string>) =>
		`https://assistant.example/callback?${new URLSearchParams(answer)}`
}));
vi.mock('#lib/server/mcp/keys.ts', () => ({
	isMcpScope: (v: string) => ['read', 'propose', 'write'].includes(v),
	isMcpReadScope: (v: string) => ['record', 'documents'].includes(v)
}));
vi.mock('#lib/server/legal/gate.ts', () => ({ mustAcceptTerms: () => termsDue }));
vi.mock('#lib/server/middleware/rate-limit.ts', () => ({
	oauthConsentRateLimiter: { consumeKey: async () => true }
}));
vi.mock('#lib/server/profile/user-profiles.ts', () => ({
	getProfilesByUserId: async () => [{ id: 12, name: 'Alex Morgan' }]
}));

const { actions, load } = await import('../+page.server');

const alex = { id: 'user-1', email: 'alex@example.com', is_approved: true };
const allowed = { decision: 'allow', profile_id: '12', scope: 'propose', read_scope: 'record' };

function event(fields: Record<string, string>, locals: Record<string, unknown> = {}) {
	const url = new URL('http://localhost/oauth/authorize?client_id=app');
	return {
		url,
		locals: { user: alex, adminUser: null, ...locals },
		cookies: { get: () => undefined },
		request: new Request(url, { method: 'POST', body: new URLSearchParams(fields) })
	} as never;
}

async function answer(fields: Record<string, string>, locals = {}) {
	try {
		return { result: await actions.default(event(fields, locals)) };
	} catch (thrown) {
		return { thrown };
	}
}

beforeEach(() => {
	termsDue = false;
	createAuthorizationCode.mockReset().mockResolvedValue('the-code');
	checkAuthorizeRequest.mockReset().mockResolvedValue({
		ok: true,
		request: {
			client: { id: 'app', name: 'Assistant', verifiedHost: null },
			redirectUri: 'https://assistant.example/callback',
			codeChallenge: 'challenge',
			state: null
		}
	});
});

describe('allowing an app', () => {
	it('makes a code for exactly what was chosen', async () => {
		const { result } = await answer(allowed);
		expect(createAuthorizationCode).toHaveBeenCalledWith({
			userId: 'user-1',
			profileId: 12,
			scope: 'propose',
			readScope: 'record',
			name: 'Assistant',
			clientId: 'app',
			redirectUri: 'https://assistant.example/callback',
			codeChallenge: 'challenge'
		});
		expect(result).toEqual({ returnTo: 'https://assistant.example/callback?code=the-code' });
	});

	it('tells the app no on anything but Allow', async () => {
		for (const decision of ['deny', '']) {
			const { result } = await answer({ ...allowed, decision });
			expect(result).toEqual({
				returnTo: 'https://assistant.example/callback?error=access_denied'
			});
		}
		expect(createAuthorizationCode).not.toHaveBeenCalled();
	});

	it.each([
		['a made-up scope', { scope: 'admin' }],
		['no scope', { scope: '' }],
		['a made-up read scope', { read_scope: 'all' }],
		['no profile', { profile_id: 'x' }]
	])('refuses %s rather than guessing', async (_what, over) => {
		const { result } = await answer({ ...allowed, ...over });
		expect(result).toMatchObject({ status: 400 });
		expect(createAuthorizationCode).not.toHaveBeenCalled();
	});

	it('checks the link again', async () => {
		checkAuthorizeRequest.mockResolvedValue({ ok: false, message: 'No.' });
		expect((await answer(allowed)).result).toMatchObject({ status: 400 });
		expect(createAuthorizationCode).not.toHaveBeenCalled();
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
		expect(createAuthorizationCode).not.toHaveBeenCalled();
	});

	it('waits for the terms', async () => {
		termsDue = true;
		expect((await answer(allowed)).thrown).toMatchObject({
			location: `/accept-terms?redirect=${encodeURIComponent('/oauth/authorize?client_id=app')}`
		});
	});
});

describe('the page', () => {
	it('comes back here after signing in', async () => {
		await expect(load(event({}, { user: null }))).rejects.toMatchObject({
			location: `/login?redirect=${encodeURIComponent('/oauth/authorize?client_id=app')}`
		});
	});

	it('shows where access goes', async () => {
		expect(await load(event({}))).toMatchObject({
			problem: null,
			returnsTo: { kind: 'web', name: 'assistant.example' },
			selectedProfileId: 12
		});
	});
});
