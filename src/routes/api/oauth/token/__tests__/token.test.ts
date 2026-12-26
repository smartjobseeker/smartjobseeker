/** POST /api/oauth/token: what an app sends, and which error it can act on. */
import { beforeEach, describe, expect, it, vi } from 'vitest';

const redeemCode = vi.fn();
const refreshTokens = vi.fn();
vi.mock('#lib/server/mcp/oauth/grants.ts', () => ({
	redeemCode: (...a: unknown[]) => redeemCode(...a),
	refreshTokens: (...a: unknown[]) => refreshTokens(...a)
}));
vi.mock('#lib/server/middleware/rate-limit.ts', () => ({
	oauthRateLimiter: { consume: async () => true },
	createRateLimitResponse: vi.fn()
}));

const { POST } = await import('../+server');

async function post(fields: Record<string, string>) {
	const request = new Request('http://localhost/api/oauth/token', {
		method: 'POST',
		body: new URLSearchParams(fields)
	});
	const response = await POST({ request, url: new URL(request.url) } as never);
	return { response, body: await response.json() };
}

const code = {
	grant_type: 'authorization_code',
	client_id: 'app',
	code: 'c',
	redirect_uri: 'https://assistant.example/callback',
	code_verifier: 'v'
};
const issued = {
	accessToken: 'a',
	refreshToken: 'r',
	expiresInSeconds: 3600,
	scope: 'propose',
	readScope: 'record'
};

beforeEach(() => {
	redeemCode.mockReset().mockResolvedValue(issued);
	refreshTokens.mockReset().mockResolvedValue(issued);
});

describe('POST /api/oauth/token', () => {
	it('trades a code for tokens nobody may cache', async () => {
		const { response, body } = await post(code);
		expect(response.status).toBe(200);
		expect(response.headers.get('cache-control')).toBe('no-store');
		expect(body).toEqual({
			access_token: 'a',
			token_type: 'Bearer',
			expires_in: 3600,
			refresh_token: 'r',
			scope: 'propose record'
		});
	});

	it('refreshes', async () => {
		await post({ grant_type: 'refresh_token', client_id: 'app', refresh_token: 'old' });
		expect(refreshTokens).toHaveBeenCalledWith({ refreshToken: 'old', clientId: 'app' });
	});

	it('says invalid_grant for one that no longer works, so the app asks to sign in', async () => {
		redeemCode.mockResolvedValue(null);
		const { response, body } = await post(code);
		expect(response.status).toBe(400);
		expect(body.error).toBe('invalid_grant');
	});

	it('does not say invalid_grant when the trouble is ours', async () => {
		vi.spyOn(console, 'error').mockImplementation(() => {});
		redeemCode.mockRejectedValue(new Error('no database'));
		const { response, body } = await post(code);
		expect(response.status).toBe(500);
		expect(body.error).toBe('server_error');
		expect(JSON.stringify(body)).not.toContain('database');
	});

	it.each([
		['invalid_request', { ...code, client_id: '' }],
		['invalid_request', { ...code, code_verifier: '' }],
		['invalid_request', { grant_type: 'refresh_token', client_id: 'app' }],
		['unsupported_grant_type', { ...code, grant_type: 'password' }],
		['invalid_target', { ...code, resource: 'https://other.example/api/mcp' }]
	])('answers %s without looking anything up', async (error, fields) => {
		const { response, body } = await post(fields as Record<string, string>);
		expect(response.status).toBe(400);
		expect(body.error).toBe(error);
		expect(redeemCode).not.toHaveBeenCalled();
		expect(refreshTokens).not.toHaveBeenCalled();
	});
});
