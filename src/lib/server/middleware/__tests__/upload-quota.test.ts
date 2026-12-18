/**
 * The per-account upload quota: 30 files an hour and 200 a day, across every
 * route that takes a file. Redis is left out (its answer is null), so the
 * in-memory buckets are what these tests read.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../redis-rate-limit', () => ({ consumeTokenBucket: async () => null }));

const { consumeUploadQuota, uploadLimitResponse, uploadRateLimiters } =
	await import('../rate-limit');

const HOUR = 60 * 60 * 1000;

function reset() {
	uploadRateLimiters.hourly.reset();
	uploadRateLimiters.daily.reset();
}

describe('consumeUploadQuota', () => {
	beforeEach(() => {
		reset();
		vi.useFakeTimers();
	});

	afterEach(() => {
		vi.useRealTimers();
		reset();
	});

	it('allows 30 in an hour and refuses the 31st', async () => {
		for (let i = 0; i < 30; i++) {
			expect(await consumeUploadQuota('user-1'), `upload ${i + 1}`).toBeNull();
		}
		const wait = await consumeUploadQuota('user-1');
		expect(wait).toBe(120); // one token every two minutes
	});

	it('counts each file of a request', async () => {
		expect(await consumeUploadQuota('user-1', 25)).toBeNull();
		expect(await consumeUploadQuota('user-1', 6)).not.toBeNull();
		expect(await consumeUploadQuota('user-1', 5)).toBeNull();
	});

	it('spends nothing for a request without files', async () => {
		for (let i = 0; i < 40; i++) expect(await consumeUploadQuota('user-1', 0)).toBeNull();
		expect(await consumeUploadQuota('user-1', 30)).toBeNull();
	});

	it('keeps accounts apart', async () => {
		await consumeUploadQuota('user-1', 30);
		expect(await consumeUploadQuota('user-1')).not.toBeNull();
		expect(await consumeUploadQuota('user-2')).toBeNull();
	});

	it('stops at 200 in a day, even spread out under the hourly limit', async () => {
		// 30 an hour, every hour: the hourly bucket alone would allow 720 a day.
		let allowed = 0;
		for (let hour = 0; hour < 24; hour++) {
			for (let i = 0; i < 30; i++) {
				if ((await consumeUploadQuota('user-1')) === null) allowed++;
			}
			vi.advanceTimersByTime(HOUR);
		}
		// A full bucket of 200, plus what it refilled over the day (200/24 an
		// hour): a token bucket allows its burst on top of its rate, so a
		// first day can reach about 400. After that it is 200 a day.
		expect(allowed).toBeGreaterThan(380);
		expect(allowed).toBeLessThanOrEqual(400);
	});

	it('answers a 429 with the wait and a readable message', async () => {
		const res = uploadLimitResponse(120);
		expect(res.status).toBe(429);
		expect(res.headers.get('Retry-After')).toBe('120');
		expect((await res.json()).message).toMatch(/uploaded a lot of files/);
	});
});
