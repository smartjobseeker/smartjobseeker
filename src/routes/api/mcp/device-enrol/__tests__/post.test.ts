/**
 * POST /api/mcp/device-enrol, as anyone on the internet may call it: nobody is
 * signed in, so what it reads and how often is held before the token counts.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';

const redeemEnrolToken = vi.fn();
const verifyEnrolGrant = vi.fn();
vi.mock('#lib/server/mcp/device-enrolment.ts', () => ({
	redeemEnrolToken: (...a: unknown[]) => redeemEnrolToken(...a),
	verifyEnrolGrant: (...a: unknown[]) => verifyEnrolGrant(...a)
}));

const consumeAddress = vi.fn();
vi.mock('#lib/server/middleware/rate-limit.ts', () => ({
	deviceEnrolRateLimiter: {
		consumeKey: (key: string) => consumeAddress(key),
		retryAfterSeconds: () => 5
	},
	mcpRateLimiter: { consumeKey: async () => true, retryAfterSeconds: () => 1 },
	createRateLimitResponse: () => new Response(null, { status: 429 })
}));

const { POST } = await import('../+server');

function post(body: string) {
	const request = new Request('http://localhost/api/mcp/device-enrol', { method: 'POST', body });
	return POST({
		request,
		url: new URL(request.url),
		getClientAddress: () => '203.0.113.7'
	} as unknown as Parameters<typeof POST>[0]);
}

beforeEach(() => {
	vi.clearAllMocks();
	consumeAddress.mockResolvedValue(true);
	verifyEnrolGrant.mockReturnValue(null);
});

describe('POST /api/mcp/device-enrol', () => {
	it('stops an address that keeps trying, before it looks at the token', async () => {
		consumeAddress.mockResolvedValue(false);
		expect((await post(JSON.stringify({ token: 'x' }))).status).toBe(429);
		expect(verifyEnrolGrant).not.toHaveBeenCalled();
		expect(redeemEnrolToken).not.toHaveBeenCalled();
	});

	it('refuses a body far larger than any token', async () => {
		expect((await post(JSON.stringify({ token: 'x'.repeat(5000) }))).status).toBe(413);
		expect(verifyEnrolGrant).not.toHaveBeenCalled();
		expect(redeemEnrolToken).not.toHaveBeenCalled();
	});

	it('refuses what is not JSON', async () => {
		expect((await post('token=x')).status).toBe(400);
	});
});
