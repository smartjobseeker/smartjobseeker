/**
 * Who a digest goes to. The account's address, whatever the profile carries
 * and whatever the retired `email_digest_send_to` setting still says.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
	findProfile: vi.fn(),
	updateSet: vi.fn(),
	sendDigestEmail: vi.fn(),
	consumeKey: vi.fn()
}));

vi.mock('#lib/server/db/index.ts', () => ({
	dbDirect: {
		query: {
			profiles: { findFirst: mocks.findProfile },
			users: { findFirst: vi.fn().mockResolvedValue({ timezone: null }) }
		},
		update: () => ({
			set: (values: unknown) => {
				mocks.updateSet(values);
				return { where: vi.fn().mockResolvedValue(undefined) };
			}
		})
	}
}));
vi.mock('#lib/server/db/schema.ts', () => ({ profiles: { id: 'id' }, users: { id: 'id' } }));
vi.mock('drizzle-orm', () => ({ eq: vi.fn() }));
vi.mock('#lib/server/utils/api-helpers.ts', () => ({
	requireAuth: (locals: { user: unknown }) => locals.user,
	parseIntParam: (value: string) => Number(value),
	requireProfileAccess: vi.fn().mockResolvedValue(undefined)
}));
vi.mock('#lib/server/email/digest.ts', () => ({ sendDigestEmail: mocks.sendDigestEmail }));
vi.mock('#lib/server/email/digest-matches.ts', () => ({
	loadDigestMatches: vi.fn().mockResolvedValue({ jobs: [], belowAsk: 0 })
}));
vi.mock('#lib/server/middleware/rate-limit.ts', () => ({
	digestSendNowRateLimiter: { consumeKey: mocks.consumeKey, retryAfterSeconds: () => 60 },
	createRateLimitResponse: () => new Response(null, { status: 429 })
}));

import { PATCH, POST } from './+server.ts';

type Event = Parameters<typeof POST>[0];

const user = { id: 'user-1', email: 'account@example.com' };

function event(body?: unknown): Event {
	return {
		params: { id: '12' },
		locals: { user },
		url: new URL('http://localhost/api/profile/12/email-digest'),
		request: new Request('http://localhost/api/profile/12/email-digest', {
			method: 'POST',
			body: body === undefined ? undefined : JSON.stringify(body)
		})
	} as unknown as Event;
}

beforeEach(() => {
	vi.clearAllMocks();
	mocks.consumeKey.mockResolvedValue(true);
	mocks.findProfile.mockResolvedValue({
		name: 'Alex Morgan',
		// What the profile says is beside the point: neither is read.
		email_address: 'someone.else@example.com',
		email_digest_send_to: 'profile',
		email_digest_frequency_days: 7,
		email_digest_min_score: 70,
		email_digest_last_sent_at: null
	});
});

describe('POST /api/profile/[id]/email-digest', () => {
	it("sends to the account's address and no other", async () => {
		const res = await POST(event());
		expect(res.status).toBe(200);
		expect(mocks.sendDigestEmail).toHaveBeenCalledTimes(1);
		expect(mocks.sendDigestEmail.mock.calls[0][0].to).toBe('account@example.com');
		expect((await res.json()).sent_to).toEqual(['account@example.com']);
	});

	it('sends nothing once the limit is reached', async () => {
		mocks.consumeKey.mockResolvedValue(false);
		const res = await POST(event());
		expect(res.status).toBe(429);
		expect(mocks.sendDigestEmail).not.toHaveBeenCalled();
	});
});

describe('PATCH /api/profile/[id]/email-digest', () => {
	it('does not store a recipient choice', async () => {
		const res = await PATCH(event({ enabled: true, send_to: 'profile' }) as never);
		expect(res.status).toBe(200);
		expect(mocks.updateSet).toHaveBeenCalledWith({ email_digest_enabled: true });
	});

	it("leaves the account's timezone alone", async () => {
		const res = await PATCH(event({ preferred_hour: 8, timezone: 'Asia/Tokyo' }) as never);
		expect(res.status).toBe(200);
		expect(mocks.updateSet.mock.calls).toEqual([[{ email_digest_preferred_hour: 8 }]]);
	});
});
