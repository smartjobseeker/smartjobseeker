import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { RequestEvent } from '@sveltejs/kit';

vi.mock('#lib/server/db/index.ts', () => ({ db: {} }));
vi.mock('#lib/server/db/schema.ts', () => ({ inbound_emails: {} }));
vi.mock('#lib/server/middleware/rate-limit.ts', () => ({
	webhookRateLimiter: { consume: async () => true },
	createRateLimitResponse: () => new Response(null, { status: 429 })
}));

const routeInboundEmail = vi.fn();
vi.mock('#lib/server/email/inbound-router.ts', () => ({
	routeInboundEmail: (...args: unknown[]) => routeInboundEmail(...args)
}));

import { getEnv } from '#lib/tools/get-env.ts';
import { POST } from './+server';

const payload = JSON.stringify({
	message: {
		sender: { email: 'alex.morgan@example.com' },
		recipient: { email: 'support@example.com' },
		subject: 'A question',
		content: { text: 'Hello' }
	}
});

function post(query = '', headers: Record<string, string> = {}) {
	const url = `https://app.example.com/api/email/inbound${query}`;
	const request = new Request(url, {
		method: 'POST',
		headers: { 'content-type': 'application/json', ...headers },
		body: payload
	});
	return POST({ request, url: new URL(url) } as unknown as RequestEvent);
}

describe('POST /api/email/inbound, who sent it', () => {
	// getEnv is mocked for every test (vitest.setup.ts); this file decides
	// what the variables under test hold.
	let env: Record<string, string> = {};

	beforeEach(() => {
		env = {};
		routeInboundEmail.mockReset().mockResolvedValue({ success: true, handler: 'support' });
		vi.mocked(getEnv).mockImplementation(
			((key: string, fallback = '') => env[key] ?? fallback) as typeof getEnv
		);
	});

	it('takes an unsigned request when nothing is configured, as unverified', async () => {
		const res = await post();

		expect(res.status).toBe(200);
		expect(routeInboundEmail.mock.calls[0][1]).toEqual({ broadcast: false, verified: false });
	});

	it('refuses a request without the secret once one is set', async () => {
		env.SJS_EMAIL_INBOUND_SECRET = 'inbound-secret';

		expect((await post()).status).toBe(403);
		expect((await post('?secret=wrong')).status).toBe(403);
		expect(routeInboundEmail).not.toHaveBeenCalled();
	});

	it('marks a request that carries the secret as verified', async () => {
		env.SJS_EMAIL_INBOUND_SECRET = 'inbound-secret';
		const res = await post('?secret=inbound-secret');

		expect(res.status).toBe(200);
		expect(routeInboundEmail.mock.calls[0][1]).toEqual({ broadcast: false, verified: true });
	});

	it('takes a broadcast copy on its own secret, never as verified', async () => {
		env.SJS_EMAIL_INBOUND_SECRET = 'inbound-secret';
		env.SJS_EMAIL_BROADCAST_SECRET = 'peer-secret';
		const res = await post('', {
			'x-sjs-broadcast': 'true',
			'x-sjs-broadcast-secret': 'peer-secret'
		});

		expect(res.status).toBe(200);
		expect(routeInboundEmail.mock.calls[0][1]).toEqual({ broadcast: true, verified: false });
	});
});
