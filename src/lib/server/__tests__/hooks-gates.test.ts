/**
 * The request hook's gates, run through `handle` itself: what a route is
 * allowed to do for an account that is shut out, and what is rate limited.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
	user: null as Record<string, unknown> | null,
	consumeKey: vi.fn()
}));

vi.mock('#lib/server/auth/better-auth.ts', () => ({
	auth: {
		api: { getSession: async () => mocks.user && { user: mocks.user, session: { id: 's' } } }
	}
}));
vi.mock('#lib/server/db/index.ts', () => ({ dbDirect: { query: {} } }));
vi.mock('#lib/server/monitoring/sentry.ts', () => ({ Sentry: {} }));
vi.mock('#lib/server/monitoring/telemetry.ts', () => ({ initTelemetry: () => {} }));
vi.mock('#lib/server/account/last-seen.ts', () => ({ recordSeen: () => {} }));
vi.mock('#lib/server/admin-access/request.ts', () => ({ recordOrRefuse: async () => undefined }));
vi.mock('#lib/server/middleware/rate-limit.ts', () => ({
	aiRateLimiter: { consumeKey: mocks.consumeKey, retryAfterSeconds: () => 5 },
	createRateLimitResponse: () => new Response('slow down', { status: 429 })
}));

import { handle } from '../../../hooks.server';

/** Send a request to a route, and say what came of it. */
async function send(routeId: string, method = 'GET') {
	const url = new URL('http://localhost:5173/anywhere');
	const resolve = vi.fn(async () => new Response('the route ran'));
	const event = {
		request: new Request(url, { method, headers: { origin: url.origin } }),
		url,
		route: { id: routeId },
		cookies: { get: () => undefined, delete: () => {} },
		locals: {}
	};
	try {
		const response = await handle({ event, resolve } as never);
		return { ran: resolve.mock.calls.length > 0, status: response.status };
	} catch (thrown) {
		const { status, location } = thrown as { status: number; location: string };
		return { ran: resolve.mock.calls.length > 0, status, location };
	}
}

const active = { id: 'u1', is_approved: true };
const downloads = [
	'/(app)/jobs/list',
	'/(app)/data/(transfer)/settings-export/download',
	'/(app)/data/(transfer)/profile-export/download',
	'/(app)/applications/[id]/activity/download'
];

beforeEach(() => {
	mocks.user = active;
	mocks.consumeKey.mockReset().mockResolvedValue(true);
});

describe('an account that is shut out', () => {
	const states: [string, Record<string, unknown>, string][] = [
		['suspended', { suspended_at: new Date() }, '/suspended'],
		['about to be erased', { deletion_requested_at: new Date() }, '/deletion-pending'],
		['waiting for approval', { is_approved: false }, '/signup/pending']
	];

	it.each(states)('reads nothing under the app when %s', async (_what, state, page) => {
		mocks.user = { ...active, ...state };
		for (const route of [...downloads, '/(app)/home']) {
			expect(await send(route), route).toEqual({ ran: false, status: 302, location: page });
		}
	});

	it.each(states)('still writes nothing when %s', async (_what, state) => {
		mocks.user = { ...active, ...state };
		expect(await send('/(app)/settings', 'POST')).toMatchObject({ ran: false, status: 403 });
	});

	it('still opens the page that says why, and signs out', async () => {
		mocks.user = { ...active, suspended_at: new Date() };
		expect(await send('/(auth)/suspended')).toEqual({ ran: true, status: 200 });
		expect(await send('/logout', 'POST')).toEqual({ ran: true, status: 200 });
	});
});

describe('any other account', () => {
	it.each(downloads)('gets %s', async (route) => {
		expect(await send(route)).toEqual({ ran: true, status: 200 });
	});

	it('is left to the route when nobody is signed in', async () => {
		mocks.user = null;
		expect(await send('/(app)/home')).toEqual({ ran: true, status: 200 });
	});
});

describe('the limit on model calls', () => {
	it.each(['/api/ai/agent', '/api/translations/auto', '/api/resume/reparse'])(
		'covers %s',
		async (route) => {
			mocks.consumeKey.mockResolvedValue(false);
			expect(await send(route, 'POST')).toEqual({ ran: false, status: 429 });
			expect(mocks.consumeKey).toHaveBeenCalledWith('u1');
			expect(await send(route)).toEqual({ ran: true, status: 200 });
		}
	);

	it('leaves an ordinary write alone', async () => {
		mocks.consumeKey.mockResolvedValue(false);
		expect(await send('/api/contacts', 'POST')).toEqual({ ran: true, status: 200 });
	});
});
