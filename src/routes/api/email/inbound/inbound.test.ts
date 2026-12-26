import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { RequestEvent } from '@sveltejs/kit';

const insertedRows: Record<string, unknown>[] = [];
vi.mock('#lib/server/db/index.ts', () => ({
	db: {
		insert: () => ({
			values: async (row: Record<string, unknown>) => {
				insertedRows.push(row);
			}
		})
	}
}));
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

function post(query = '', headers: Record<string, string> = {}, body: string = payload) {
	const url = `https://app.example.com/api/email/inbound${query}`;
	const request = new Request(url, {
		method: 'POST',
		headers: { 'content-type': 'application/json', ...headers },
		body
	});
	return POST({ request, url: new URL(url) } as unknown as RequestEvent);
}

describe('POST /api/email/inbound, who sent it', () => {
	// getEnv is mocked for every test (vitest.setup.ts); this file decides
	// what the variables under test hold.
	let env: Record<string, string> = {};

	beforeEach(() => {
		env = {};
		insertedRows.length = 0;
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

	// The provider's setup handshake: it posts a token and expects it back.
	// This branch writes a row, so it comes after the secret, not before it.
	describe('the provider’s verification handshake', () => {
		const handshake = JSON.stringify({
			type: 'webhook_verification',
			verification_token: 'tok-123',
			webhook: { url: 'https://app.example.com/api/email/inbound' },
			padding: 'x'.repeat(5000)
		});

		it('echoes the token and keeps a short note of it', async () => {
			const res = await post('', {}, handshake);

			expect(await res.json()).toEqual({ verification_token: 'tok-123' });
			expect(insertedRows).toHaveLength(1);
			expect(String(insertedRows[0].body_text).length).toBeLessThanOrEqual(2000);
			expect(routeInboundEmail).not.toHaveBeenCalled();
		});

		it('keeps the secret in the webhook URL out of the row', async () => {
			env.SJS_EMAIL_INBOUND_SECRET = 'inbound-secret';
			const withSecret = JSON.stringify({
				type: 'webhook_verification',
				verification_token: 'tok-123',
				webhook: { url: 'https://app.example.com/api/email/inbound?secret=inbound-secret' }
			});

			expect((await post('?secret=inbound-secret', {}, withSecret)).status).toBe(200);
			expect(insertedRows).toHaveLength(1);
			expect(insertedRows[0].recipient).toBe('https://app.example.com/api/email/inbound?secret=…');
			expect(JSON.stringify(insertedRows[0])).not.toContain('inbound-secret');
		});

		it('writes nothing for a caller without the secret once one is set', async () => {
			env.SJS_EMAIL_INBOUND_SECRET = 'inbound-secret';

			expect((await post('', {}, handshake)).status).toBe(403);
			expect(insertedRows).toHaveLength(0);

			expect((await post('?secret=inbound-secret', {}, handshake)).status).toBe(200);
			expect(insertedRows).toHaveLength(1);
		});
	});

	// Every message used to be printed to the log, 2,000 characters of it,
	// before anything had checked who sent it. A sign-in code is in the first
	// line of the mail that carries it.
	it('logs that a message came in, and none of what it says', async () => {
		const log = vi.spyOn(console, 'log').mockImplementation(() => {});
		await post('', {}, payload.replace('Hello', 'Your sign-in code is 481516'));

		const logged = JSON.stringify(log.mock.calls);
		expect(logged).toContain('POST received');
		expect(logged).not.toContain('481516');
		log.mockRestore();
	});

	it('logs a relay address without its token', async () => {
		const log = vi.spyOn(console, 'log').mockImplementation(() => {});
		await post('', {}, payload.replace('support@', 'verify-a1b2c3d4e5f6@'));

		const logged = JSON.stringify(log.mock.calls);
		expect(logged).toContain('to=verify-…@example.com');
		expect(logged).not.toContain('a1b2c3d4e5f6');
		log.mockRestore();
	});
});

describe('POST /api/email/inbound, what is passed on to other instances', () => {
	let env: Record<string, string> = {};
	const fetchMock = vi.fn();

	beforeEach(() => {
		env = {
			SJS_EMAIL_BROADCAST_TARGETS: 'https://dev.example.com/api/email/inbound',
			SJS_EMAIL_BROADCAST_SECRET: 'peer-secret'
		};
		fetchMock.mockReset().mockResolvedValue(new Response(null, { status: 200 }));
		vi.stubGlobal('fetch', fetchMock);
		vi.mocked(getEnv).mockImplementation(
			((key: string, fallback = '') => env[key] ?? fallback) as typeof getEnv
		);
	});

	it('passes on relay mail whose token no profile here has', async () => {
		routeInboundEmail.mockReset().mockResolvedValue({
			success: false,
			handler: 'verification-relay',
			message: 'Unknown verification email token',
			unknownToken: true
		});

		await post();

		expect(fetchMock).toHaveBeenCalledTimes(1);
		const [url, init] = fetchMock.mock.calls[0];
		expect(url).toBe('https://dev.example.com/api/email/inbound');
		expect(init.headers['x-sjs-broadcast']).toBe('true');
		expect(init.headers['x-sjs-broadcast-secret']).toBe('peer-secret');
	});

	it.each([
		['support mail', { success: true, handler: 'support', message: 'Opened ticket #3' }],
		[
			'relay mail for a profile here',
			{
				success: true,
				handler: 'verification-relay',
				message: 'Email stored but no active blocked run found for this profile',
				unknownToken: false
			}
		],
		['mail to an unknown recipient', { success: true, handler: 'unhandled', message: 'x' }]
	])('keeps %s here', async (_label, result) => {
		routeInboundEmail.mockReset().mockResolvedValue(result);

		await post();

		expect(fetchMock).not.toHaveBeenCalled();
	});

	it('never passes on a copy it was given', async () => {
		routeInboundEmail.mockReset().mockResolvedValue({
			success: false,
			handler: 'verification-relay',
			message: 'Unknown verification email token',
			unknownToken: true
		});

		await post('', { 'x-sjs-broadcast': 'true', 'x-sjs-broadcast-secret': 'peer-secret' });

		expect(fetchMock).not.toHaveBeenCalled();
	});
});
