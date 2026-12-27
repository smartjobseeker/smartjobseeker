import { beforeEach, describe, expect, it, vi } from 'vitest';

const redeemDeviceCode = vi.fn();
let withinLimit = true;
vi.mock('#lib/server/device-sign-in/code.ts', () => ({
	redeemDeviceCode: (...a: unknown[]) => redeemDeviceCode(...a)
}));
vi.mock('#lib/server/middleware/rate-limit.ts', () => ({
	deviceSignInRateLimiter: { consume: async () => withinLimit, retryAfterSeconds: () => 5 },
	createRateLimitResponse: () => new Response(null, { status: 429 })
}));

const { GET, POST } = await import('../+server');

const post = (body: string) =>
	POST({
		request: new Request('http://localhost/api/device-sign-in', { method: 'POST', body })
	} as never) as Promise<Response>;

beforeEach(() => {
	withinLimit = true;
	redeemDeviceCode
		.mockReset()
		.mockResolvedValue({ ok: true, id: 41, key: 'sjs_key', name: 'Home laptop' });
});

describe('/api/device-sign-in', () => {
	it('says that this server has the sign-in', async () => {
		const response = (await GET({} as never)) as Response;
		expect(await response.json()).toEqual({ sign_in: true });
	});

	it('hands the key over once, and to no cache', async () => {
		const response = await post(JSON.stringify({ code: 'c', verifier: 'v' }));
		expect(await response.json()).toEqual({
			device_key: 'sjs_key',
			api_key_id: 41,
			name: 'Home laptop'
		});
		expect(response.headers.get('cache-control')).toBe('no-store');
	});

	it('passes a refusal on', async () => {
		redeemDeviceCode.mockResolvedValue({ ok: false, status: 409, error: 'Used.' });
		const response = await post(JSON.stringify({ code: 'c', verifier: 'v' }));
		expect(response.status).toBe(409);
		expect(await response.json()).toEqual({ error: 'Used.' });
	});

	it.each(['', 'null', '[]', '{"code":"c"}', '{"code":1,"verifier":"v"}'])(
		'refuses the body %j',
		async (body) => {
			expect((await post(body)).status).toBe(400);
			expect(redeemDeviceCode).not.toHaveBeenCalled();
		}
	);

	it('slows down a loop', async () => {
		withinLimit = false;
		expect((await post(JSON.stringify({ code: 'c', verifier: 'v' }))).status).toBe(429);
		expect(redeemDeviceCode).not.toHaveBeenCalled();
	});
});
