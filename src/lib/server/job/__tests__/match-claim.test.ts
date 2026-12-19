import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
	answeredAlready,
	claimMatch,
	MATCH_CLAIM_TTL_MS,
	scoredSince,
	stillWantsScoring,
	waitForMatchClaim,
	type ClaimRedis
} from '../match-claim.js';

/** An in-memory Redis that knows SET [NX] PX, GET and the release script. */
function fakeRedis() {
	const store = new Map<string, { value: string; expiresAt: number }>();
	const live = (key: string) => {
		const entry = store.get(key);
		if (entry && entry.expiresAt <= Date.now()) store.delete(key);
		return store.get(key);
	};
	const redis = {
		store,
		down: false,
		async set(key: string, value: string, _px: 'PX', ttlMs: number, nx?: 'NX') {
			if (redis.down) throw new Error('Connection is closed.');
			if (nx && live(key)) return null;
			store.set(key, { value, expiresAt: Date.now() + ttlMs });
			return 'OK' as const;
		},
		async get(key: string) {
			if (redis.down) throw new Error('Connection is closed.');
			return live(key)?.value ?? null;
		},
		async eval(_script: string, _n: number, key: string | number, holder: string | number) {
			if (redis.down) throw new Error('Connection is closed.');
			const entry = live(String(key));
			if (entry?.value !== holder) return 0;
			store.delete(String(key));
			return 1;
		}
	};
	return redis as typeof redis & ClaimRedis;
}

describe('match claim', () => {
	beforeEach(() => {
		vi.useFakeTimers();
		vi.spyOn(console, 'warn').mockImplementation(() => {});
	});
	afterEach(() => {
		vi.useRealTimers();
		vi.restoreAllMocks();
	});

	it('gives a pair to one scorer and turns the other away', async () => {
		const redis = fakeRedis();
		const loop = await claimMatch(redis, 12, 100, 'loop:a');
		expect(loop).not.toBeNull();
		expect(await claimMatch(redis, 12, 100, 'queue:1')).toBeNull();

		await loop!.release();
		expect(await claimMatch(redis, 12, 100, 'queue:1')).not.toBeNull();
	});

	it('keeps pairs apart: another job, or another profile, is free', async () => {
		const redis = fakeRedis();
		await claimMatch(redis, 12, 100, 'loop:a');
		expect(await claimMatch(redis, 12, 101, 'queue:1')).not.toBeNull();
		expect(await claimMatch(redis, 13, 100, 'queue:2')).not.toBeNull();
	});

	it('does not drop a claim that expired and went to someone else', async () => {
		const redis = fakeRedis();
		const first = await claimMatch(redis, 12, 100, 'loop:a');
		vi.advanceTimersByTime(MATCH_CLAIM_TTL_MS + 1);
		const second = await claimMatch(redis, 12, 100, 'queue:1');
		expect(second).not.toBeNull();

		await first!.release();
		expect(await claimMatch(redis, 12, 100, 'queue:2')).toBeNull();
	});

	it('frees a pair by itself when its holder never releases', async () => {
		const redis = fakeRedis();
		await claimMatch(redis, 12, 100, 'loop:a');
		vi.advanceTimersByTime(MATCH_CLAIM_TTL_MS + 1);
		expect(await claimMatch(redis, 12, 100, 'queue:1')).not.toBeNull();
	});

	it('waits for the holder, and takes the pair when it is released', async () => {
		const redis = fakeRedis();
		const loop = await claimMatch(redis, 12, 100, 'loop:a');
		const waiting = waitForMatchClaim(redis, 12, 100, 'queue:1', 10_000, 500);

		await vi.advanceTimersByTimeAsync(2_000);
		await loop!.release();
		await vi.advanceTimersByTimeAsync(500);
		expect(await waiting).not.toBeNull();
	});

	it('gives up waiting after the limit', async () => {
		const redis = fakeRedis();
		await claimMatch(redis, 12, 100, 'loop:a');
		const waiting = waitForMatchClaim(redis, 12, 100, 'queue:1', 3_000, 500);
		await vi.advanceTimersByTimeAsync(3_500);
		expect(await waiting).toBeNull();
	});

	it('remembers when a pair was last scored', async () => {
		const redis = fakeRedis();
		vi.setSystemTime(new Date('2026-12-05T10:00:00Z'));
		const asked = Date.now();
		expect(await scoredSince(redis, 12, 100, asked)).toBe(false);

		vi.advanceTimersByTime(5_000);
		const claim = await claimMatch(redis, 12, 100, 'loop:a');
		await claim!.scored();

		expect(await scoredSince(redis, 12, 100, asked)).toBe(true);
		// A request made after that scoring has not been answered by it.
		expect(await scoredSince(redis, 12, 100, Date.now() + 1)).toBe(false);
		expect(await scoredSince(redis, 12, 101, asked)).toBe(false);
	});

	it('scores as before when Redis cannot be asked', async () => {
		const redis = fakeRedis();
		redis.down = true;
		const claim = await claimMatch(redis, 12, 100, 'loop:a');
		expect(claim).not.toBeNull();
		await expect(claim!.scored()).resolves.toBeUndefined();
		await expect(claim!.release()).resolves.toBeUndefined();
		expect(await scoredSince(redis, 12, 100, 0)).toBe(false);
	});
});

describe('stillWantsScoring', () => {
	it('wants a pair with no row, or with a re-score flagged', () => {
		expect(stillWantsScoring(undefined)).toBe(true);
		expect(
			stillWantsScoring({ score: 70, skip_reason: null, rescore_requested_at: new Date() })
		).toBe(true);
	});

	it('leaves a pair the queue scored in the meantime', () => {
		expect(stillWantsScoring({ score: 70, skip_reason: null, rescore_requested_at: null })).toBe(
			false
		);
	});
});

describe('answeredAlready', () => {
	const row = { score: 70, skip_reason: null, rescore_requested_at: null };

	it('is never answered without a row, or while a re-score is flagged', () => {
		expect(answeredAlready(undefined, 'system', true)).toBe(false);
		expect(answeredAlready({ ...row, rescore_requested_at: new Date() }, 'system', true)).toBe(
			false
		);
		expect(answeredAlready({ ...row, rescore_requested_at: new Date() }, 'user', true)).toBe(false);
	});

	it("answers an import's job with any score the loop wrote first", () => {
		expect(answeredAlready(row, 'system', false)).toBe(true);
	});

	it('answers a person only with a score made after they asked', () => {
		expect(answeredAlready(row, 'user', false)).toBe(false);
		expect(answeredAlready(row, 'user', true)).toBe(true);
	});
});
