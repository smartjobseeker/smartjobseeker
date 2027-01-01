/**
 * Sign-in mail is counted per recipient, and what sendEmail prints names
 * nobody. Redis is left out (its answer is null), so the in-memory buckets are
 * what these tests read.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const logged = vi.hoisted(() => [] as Array<Record<string, unknown>>);

vi.mock('#lib/server/db/index.ts', () => ({
	dbDirect: {
		insert: () => ({
			values: async (row: Record<string, unknown>) => {
				logged.push(row);
			}
		})
	}
}));
vi.mock('#lib/server/db/schema.ts', () => ({ sent_emails: {} }));
vi.mock('#lib/server/middleware/redis-rate-limit.ts', () => ({
	consumeTokenBucket: async () => null
}));
vi.mock('#lib/tools/get-env.ts', () => ({
	getEnv: (key: string, fallback: string) => (key === 'SJS_SMTP2GO_API_KEY' ? 'key' : fallback)
}));

import {
	authMailRateLimiter,
	confirmMailRateLimiter,
	resetMailRateLimiter
} from '#lib/server/middleware/rate-limit.ts';
import { sendEmail, type EmailType } from '../index';

const fetchMock = vi.fn();
let printed: string[];

const mail = (type: EmailType | undefined, to = 'alex.morgan@acme.io') =>
	sendEmail({ to, subject: `For Alex about ${to}`, html: '<p>link</p>', type, userId: 'user-1' });

beforeEach(() => {
	logged.length = 0;
	printed = [];
	authMailRateLimiter.reset();
	confirmMailRateLimiter.reset();
	resetMailRateLimiter.reset();
	fetchMock.mockReset().mockImplementation(async () => ({
		ok: true,
		json: async () => ({ data: { succeeded: 1, failed: 0, email_id: 'abc' } })
	}));
	vi.stubGlobal('fetch', fetchMock);
	for (const level of ['log', 'warn', 'error'] as const) {
		vi.spyOn(console, level).mockImplementation(
			(...args) => void printed.push(args.map(String).join(' '))
		);
	}
});
afterEach(() => vi.restoreAllMocks());

describe('mail to one address', () => {
	it.each(['password_reset', 'verification', 'email_change', 'welcome'] as const)(
		'stops at a handful of %s mails, and records the ones it dropped',
		async (type) => {
			for (let i = 0; i < 8; i++) await mail(type);

			expect(fetchMock).toHaveBeenCalledTimes(5);
			expect(logged.map((row) => row.status)).toEqual([
				...Array(5).fill('sent'),
				...Array(3).fill('skipped')
			]);
			expect(logged.at(-1)!.error).toMatch(/too many/i);
		}
	);

	// The hour's number grows back, so on its own it lets a stranger send somebody
	// a mail every twelve minutes for as long as they like.
	it.each(['password_reset', 'verification'] as const)(
		'stops at a handful of %s mails a day',
		async (type) => {
			for (let hour = 0; hour < 4; hour++) {
				authMailRateLimiter.reset();
				for (let i = 0; i < 3; i++) await mail(type);
			}
			expect(fetchMock).toHaveBeenCalledTimes(5);
		}
	);

	it('counts one mailbox however its address is written', async () => {
		for (const to of ['Alex@acme.io', 'alex+1@acme.io', 'alex+2@acme.io', 'ALEX+3@ACME.IO']) {
			await mail('verification', to);
		}
		await mail('verification', 'alex@acme.io');
		await mail('verification', 'alex+4@acme.io');

		expect(fetchMock).toHaveBeenCalledTimes(5);
	});

	it('counts another address and another kind of mail apart', async () => {
		for (let i = 0; i < 6; i++) await mail('verification');
		fetchMock.mockClear();

		await mail('password_reset');
		await mail('verification', 'robin@acme.io');

		expect(fetchMock).toHaveBeenCalledTimes(2);
	});

	it.each(['digest', 'admin_notification', 'support_reply', undefined] as const)(
		'does not count %s mail',
		async (type) => {
			for (let i = 0; i < 8; i++) await mail(type);
			expect(fetchMock).toHaveBeenCalledTimes(8);
		}
	);
});

describe('what the log says of a mail', () => {
	it('is its kind and its user, never the address or the subject', async () => {
		await mail('password_reset');
		await mail('verification', 'alex.morgan@example.com');
		for (let i = 0; i < 6; i++) await mail('welcome');

		const text = printed.join('\n');
		expect(text).toContain('password_reset mail for user user-1');
		expect(text).toContain('a reserved address');
		expect(text).toContain('too many to this address');
		expect(text).not.toMatch(/alex|acme|example\.com/i);
	});

	it('leaves the address out of what the provider answered', async () => {
		fetchMock.mockResolvedValueOnce({
			ok: false,
			status: 400,
			text: async () => 'bad recipient alex.morgan@acme.io'
		});
		await expect(mail('digest')).rejects.toThrow('bad recipient the recipient');

		fetchMock.mockResolvedValueOnce({
			ok: true,
			json: async () => ({ data: { failed: 1, failures: ['alex.morgan@acme.io: blocked'] } })
		});
		await expect(mail('digest')).rejects.toThrow('the recipient: blocked');

		expect(printed.join('\n')).not.toContain('alex.morgan');
	});
});
