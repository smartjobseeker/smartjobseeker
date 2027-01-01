/** The day's number of sign-ups: who hears of it, and how often. */
import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
	room: true,
	calm: true,
	told: new Set<string>(),
	notice: vi.fn()
}));
vi.mock('#lib/server/ops/notify.ts', () => ({ sendOpsNotice: mocks.notice }));
vi.mock('#lib/server/middleware/rate-limit.ts', () => ({
	SIGNUPS_PER_DAY: 100,
	signupsRateLimiter: { consumeKey: async () => mocks.room },
	signupsHalfwayRateLimiter: { consumeKey: async () => mocks.calm },
	signupNoticeRateLimiter: {
		consumeKey: async (key: string) => !mocks.told.has(key) && !!mocks.told.add(key)
	}
}));

const { requireSignupPlace, takeSignupPlace } = await import('../signup-room.ts');

beforeEach(() => {
	Object.assign(mocks, { room: true, calm: true });
	mocks.told.clear();
	mocks.notice.mockReset().mockResolvedValue(undefined);
});

describe('takeSignupPlace', () => {
	it('says nothing on an ordinary day', async () => {
		expect(await takeSignupPlace()).toBe(true);
		expect(mocks.notice).not.toHaveBeenCalled();
	});

	it('tells the operator once at half the number, and once when it is used up', async () => {
		mocks.calm = false;
		expect(await takeSignupPlace()).toBe(true);
		expect(await takeSignupPlace()).toBe(true);
		mocks.room = false;
		expect(await takeSignupPlace()).toBe(false);
		await expect(requireSignupPlace()).rejects.toThrow('a lot of sign-ups today');
		expect(mocks.notice.mock.calls.map(([n]) => n.subject)).toEqual([
			'Many sign-ups today',
			'Sign-ups are full for today'
		]);
	});

	it('does not wait for the notice, or fail with it', async () => {
		const error = vi.spyOn(console, 'error').mockImplementation(() => {});
		mocks.calm = false;
		mocks.notice.mockRejectedValue(new Error('down'));
		expect(await takeSignupPlace()).toBe(true);
		await vi.waitFor(() => expect(error).toHaveBeenCalled());
		error.mockRestore();
	});
});
