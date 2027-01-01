/**
 * POST /api/mcp — the handshake, and what it leaves behind.
 *
 * `initialize` is the one message in which a client says what it is, and
 * Connected Apps shows that next to the key. The rest of a session is tool
 * calls that say nothing about the client, so they must not touch the record
 * `initialize` wrote, and a request that did not verify must not write one.
 */

import { beforeEach, describe, expect, it, vi } from 'vitest';

const verifyMcpKey = vi.fn();
const recordMcpClient = vi.fn();

vi.mock('#lib/server/mcp/keys.ts', () => ({
	verifyMcpKey: (...a: unknown[]) => verifyMcpKey(...a),
	recordMcpClient: (...a: unknown[]) => recordMcpClient(...a)
}));

const verifyAccessToken = vi.fn();
vi.mock('#lib/server/mcp/oauth/grants.ts', () => ({
	verifyAccessToken: (...a: unknown[]) => verifyAccessToken(...a)
}));

const callTool = vi.fn();
vi.mock('#lib/server/mcp/call.ts', () => ({
	callTool: (...a: unknown[]) => callTool(...a)
}));

vi.mock('#lib/server/mcp/tools.ts', () => ({
	instructionsFor: () => 'instructions',
	toolsFor: async () => []
}));

const consumeAccount = vi.fn();
vi.mock('#lib/server/middleware/rate-limit.ts', () => ({
	mcpRateLimiter: { consumeKey: async () => true, retryAfterSeconds: () => 1 },
	writeBudgetLimiter: { consumeKey: async () => true, retryAfterSeconds: () => 1 },
	mcpAccountRateLimiter: {
		consumeKey: (key: string) => consumeAccount(key),
		retryAfterSeconds: () => 1
	},
	createRateLimitResponse: () => new Response(null, { status: 429 })
}));

const { POST } = await import('../+server');

function post(body: unknown) {
	const request = new Request('http://localhost/api/mcp', {
		method: 'POST',
		headers: { authorization: 'Bearer sjsmcp_abc', 'content-type': 'application/json' },
		body: JSON.stringify(body)
	});
	return POST({ request, url: new URL(request.url) } as unknown as Parameters<typeof POST>[0]);
}

const clientInfo = { name: 'Claude Code', version: '2.1.282' };

beforeEach(() => {
	verifyMcpKey.mockReset();
	recordMcpClient.mockReset();
	callTool.mockReset();
	consumeAccount.mockReset().mockResolvedValue(true);
	verifyMcpKey.mockResolvedValue({
		keyId: 7,
		userId: 'user-1',
		profileId: 12,
		scope: 'propose',
		readScope: 'record',
		name: 'Claude Desktop'
	});
});

describe('initialize', () => {
	it('records what the client says it is against the key it used', async () => {
		const res = await post({
			jsonrpc: '2.0',
			id: 1,
			method: 'initialize',
			params: { protocolVersion: '2025-06-18', capabilities: {}, clientInfo }
		});

		expect(res.status).toBe(200);
		expect(recordMcpClient).toHaveBeenCalledWith(7, clientInfo);
	});

	it('leaves the record alone on every other call', async () => {
		await post({ jsonrpc: '2.0', id: 2, method: 'tools/list' });
		await post({ jsonrpc: '2.0', id: 3, method: 'ping' });
		await post({ jsonrpc: '2.0', method: 'notifications/initialized' });

		expect(recordMcpClient).not.toHaveBeenCalled();
	});

	it('records nothing for a key that did not verify', async () => {
		verifyMcpKey.mockResolvedValue(null);

		const res = await post({
			jsonrpc: '2.0',
			id: 1,
			method: 'initialize',
			params: { clientInfo }
		});

		expect(res.status).toBe(401);
		expect(recordMcpClient).not.toHaveBeenCalled();
	});
});

describe('who gets in', () => {
	const call = (authorization?: string) => {
		const request = new Request('http://localhost/api/mcp', {
			method: 'POST',
			headers: {
				'content-type': 'application/json',
				...(authorization ? { authorization } : {})
			},
			body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'ping' })
		});
		return POST({ request, url: new URL(request.url) } as unknown as Parameters<typeof POST>[0]);
	};

	it('tells an app without a token where to find out how to sign in', async () => {
		const res = await call();
		expect(res.status).toBe(401);
		const challenge = res.headers.get('www-authenticate');
		expect(challenge).toMatch(/resource_metadata="[^"]+\/oauth-protected-resource\/api\/mcp"/);
		expect(challenge).not.toContain('error=');
	});

	it('takes a token from signing in where it takes a key', async () => {
		verifyAccessToken.mockResolvedValue({ keyId: 8, userId: 'user-1', profileId: 12 });
		expect((await call('Bearer sjsmcpat_abc')).status).toBe(200);
		expect(verifyMcpKey).not.toHaveBeenCalled();

		verifyAccessToken.mockResolvedValue(null);
		const res = await call('Bearer sjsmcpat_abc');
		expect(res.status).toBe(401);
		expect(res.headers.get('www-authenticate')).toContain('error="invalid_token"');
	});
});

describe('how much one request can do', () => {
	const read = {
		jsonrpc: '2.0',
		id: 1,
		method: 'tools/call',
		params: { name: 'list_jobs', arguments: {} }
	};

	it('refuses an array of messages, and runs none of them', async () => {
		const res = await post([read, read, read]);
		expect(res.status).toBe(400);
		expect((await res.json()).error.message).toContain('Batches');
		expect(callTool).not.toHaveBeenCalled();
	});

	it('refuses a message over the size limit', async () => {
		const res = await post({ ...read, params: { name: 'x'.repeat(2 * 1024 * 1024) } });
		expect(res.status).toBe(413);
		expect(callTool).not.toHaveBeenCalled();
	});

	it('counts against the account, whichever key was used', async () => {
		consumeAccount.mockResolvedValue(false);
		const res = await post(read);
		expect(res.status).toBe(429);
		expect(consumeAccount).toHaveBeenCalledWith('mcp-user:user-1');
		expect(callTool).not.toHaveBeenCalled();
	});

	it('accepts a notification without a body', async () => {
		const res = await post({ jsonrpc: '2.0', method: 'notifications/initialized' });
		expect(res.status).toBe(202);
	});
});
