/** What an app can ask, and how the documents that tell it to ask line up. */
import { createHash } from 'node:crypto';
import { describe, expect, it, vi } from 'vitest';

vi.mock('#lib/tools/get-env.ts', () => ({
	getEnv: (key: string, fallback = '') =>
		({ SJS_AUTH_SECRET: 'test-secret', SJS_APP_URL_HOST: 'https://jobs.example' })[key] ?? fallback
}));

import { answerUrl, checkAuthorizeRequest } from '../authorize';
import { registerClient } from '../clients';
import {
	authorizationServerMetadata,
	challengeFor,
	namesThisServer,
	protectedResourceMetadata
} from '../metadata';
import { isCodeChallenge, verifierMatches } from '../secrets';

const HERE = new URL('http://internal:3000/oauth/authorize');
const redirectUri = 'https://assistant.example/callback?keep=1';

function link(over: Record<string, string | null> = {}): URL {
	const registered = registerClient({ client_name: 'Assistant', redirect_uris: [redirectUri] });
	if (!registered.ok) throw new Error('not registered');
	const url = new URL('https://jobs.example/oauth/authorize');
	const params = {
		client_id: registered.client.id,
		redirect_uri: redirectUri,
		response_type: 'code',
		code_challenge: 'c'.repeat(43),
		code_challenge_method: 'S256',
		state: 'abc',
		resource: 'https://jobs.example/api/mcp',
		...over
	};
	for (const [name, value] of Object.entries(params)) {
		if (value !== null) url.searchParams.set(name, value);
	}
	return url;
}

describe('checkAuthorizeRequest', () => {
	it('passes a complete request', async () => {
		expect(await checkAuthorizeRequest(link())).toMatchObject({
			ok: true,
			request: { client: { name: 'Assistant' }, redirectUri, state: 'abc' }
		});
	});

	it('does without the two that are optional', async () => {
		const check = await checkAuthorizeRequest(link({ state: null, resource: null }));
		expect(check).toMatchObject({ ok: true, request: { state: null } });
	});

	it.each([
		['no app', { client_id: null }],
		['an unknown app', { client_id: 'sjsapp_x.y' }],
		['an address it did not register', { redirect_uri: 'https://evil.example/callback' }],
		['no address', { redirect_uri: null }],
		['a token instead of a code', { response_type: 'token' }],
		['no challenge', { code_challenge: null }],
		['a plain challenge', { code_challenge_method: 'plain' }],
		['an unstated method', { code_challenge_method: null }],
		['another server', { resource: 'https://other.example/api/mcp' }]
	])('refuses %s', async (_what, over) => {
		expect((await checkAuthorizeRequest(link(over))).ok).toBe(false);
	});

	it('refuses a parameter given twice', async () => {
		const url = link();
		url.searchParams.append('redirect_uri', 'https://evil.example/callback');
		expect((await checkAuthorizeRequest(url)).ok).toBe(false);
	});

	it('answers at the registered address, with the state and who answered', async () => {
		const check = await checkAuthorizeRequest(link());
		if (!check.ok) throw new Error(check.message);
		const answer = new URL(answerUrl(check.request, { code: 'x' }, HERE));
		expect(answer.origin + answer.pathname).toBe('https://assistant.example/callback');
		expect(Object.fromEntries(answer.searchParams)).toEqual({
			keep: '1',
			code: 'x',
			state: 'abc',
			iss: 'https://jobs.example'
		});
	});
});

describe('the documents', () => {
	it('agree with each other and use the public address', () => {
		const resource = protectedResourceMetadata(HERE);
		const server = authorizationServerMetadata(HERE);
		expect(resource.resource).toBe('https://jobs.example/api/mcp');
		expect(resource.authorization_servers).toEqual([server.issuer]);
		expect(server.token_endpoint).toBe('https://jobs.example/api/oauth/token');
		// Claude and ChatGPT only use a client document when all of these are there.
		expect(server.client_id_metadata_document_supported).toBe(true);
		expect(server.token_endpoint_auth_methods_supported).toContain('none');
		expect(server.code_challenge_methods_supported).toEqual(['S256']);
	});

	it('are named by a refused call, which is only an error with a token', () => {
		const where =
			'resource_metadata="https://jobs.example/.well-known/oauth-protected-resource/api/mcp"';
		expect(challengeFor(HERE, false)).toContain(where);
		expect(challengeFor(HERE, false)).not.toContain('error=');
		expect(challengeFor(HERE, true)).toContain('error="invalid_token"');
	});

	it('know this server by its addresses only', () => {
		for (const mine of [
			'https://jobs.example/api/mcp',
			'https://jobs.example/api/mcp/',
			'https://jobs.example',
			'https://jobs.example/api/mcp?tools=per-section'
		]) {
			expect(namesThisServer(mine, HERE), mine).toBe(true);
		}
		for (const other of [
			'https://jobs.example/api/mcpx',
			'https://jobs.example.evil.example/api/mcp',
			'http://jobs.example/api/mcp',
			'api/mcp'
		]) {
			expect(namesThisServer(other, HERE), other).toBe(false);
		}
	});
});

describe('PKCE', () => {
	// The pair printed in RFC 7636, appendix B.
	const verifier = 'dBjftJeZ4CVP-mB92K27uhbUJU1p1r_wW1gFWFOEjXk';
	const challenge = 'E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM';

	it('accepts the verifier a challenge was made from, and no other', () => {
		expect(verifierMatches(verifier, challenge)).toBe(true);
		expect(verifierMatches('x'.repeat(43), challenge)).toBe(false);
		// `plain`: presenting the challenge itself.
		expect(verifierMatches(challenge, challenge)).toBe(false);
	});

	it('refuses a verifier too short to be safe', () => {
		const short = createHash('sha256').update('abc').digest('base64url');
		expect(verifierMatches('abc', short)).toBe(false);
		expect(isCodeChallenge('abc')).toBe(false);
	});
});
