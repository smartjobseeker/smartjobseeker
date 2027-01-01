/** A demo gives nobody a device: whoever takes it gets imports run there with their sign-ins. */
import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
	shareDevice: vi.fn(async () => ({ success: true })),
	createDeviceInvite: vi.fn(async () => ({ success: true, token: 't' }))
}));
const room = vi.hoisted(() => ({ left: true }));
vi.mock('#lib/server/device-shares.ts', () => mocks);
vi.mock('#lib/server/middleware/rate-limit.ts', () => ({
	deviceInviteRateLimiter: { consumeKey: async () => room.left }
}));

import { POST as share } from '../+server';
import { POST as invite } from '../invite/+server';

beforeEach(() => vi.clearAllMocks());

describe.each([
	['sharing with a contact', share, mocks.shareDevice],
	['an invite link', invite, mocks.createDeviceInvite]
])('%s', (_what, handler, given) => {
	const post = (is_demo: boolean) =>
		(handler as (event: unknown) => Promise<Response>)({
			locals: { user: { id: 'user-1', is_demo }, session: {} },
			url: new URL('https://jobs.example.com/api/device-shares'),
			request: { json: async () => ({ apiKeyId: 4, userId: 'user-2' }) }
		});

	it('is refused for a demo', async () => {
		expect((await post(true)).status).toBe(403);
		expect(given).not.toHaveBeenCalled();
	});

	it('works for any other account', async () => {
		expect((await post(false)).status).toBe(200);
		expect(given).toHaveBeenCalledOnce();
	});
});

it('makes only some invites a day for one account', async () => {
	room.left = false;
	const answer = await (invite as (event: unknown) => Promise<Response>)({
		locals: { user: { id: 'user-1', is_demo: false }, session: {} },
		url: new URL('https://jobs.example.com/api/device-shares/invite'),
		request: { json: async () => ({ apiKeyId: 4 }) }
	});
	expect(answer.status).toBe(429);
	expect(mocks.createDeviceInvite).not.toHaveBeenCalled();
	room.left = true;
});
