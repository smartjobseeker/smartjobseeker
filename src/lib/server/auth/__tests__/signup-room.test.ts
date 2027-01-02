/** The day's number of sign-ups: who hears of it, and how often. */
import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
	room: true,
	calm: true,
	told: new Set<string>(),
	notice: vi.fn(),
	resends: 2,
	resets: 2
}));
vi.mock('#lib/server/ops/notify.ts', () => ({ sendOpsNotice: mocks.notice }));
vi.mock('#lib/server/middleware/rate-limit.ts', () => ({
	SIGNUPS_PER_DAY: 100,
	RESETS_PER_DAY: 100,
	confirmResendsRateLimiter: {
		consumeKey: async () => mocks.resends > 0 && !!mocks.resends--,
		giveBack: async () => void mocks.resends++,
		hasRoom: async () => mocks.resends > 0
	},
	resetMailsRateLimiter: {
		consumeKey: async () => mocks.resets > 0 && !!mocks.resets--,
		giveBack: async () => void mocks.resets++,
		hasRoom: async () => mocks.resets > 0
	},
	signupsRateLimiter: { consumeKey: async () => mocks.room },
	signupsHalfwayRateLimiter: { consumeKey: async () => mocks.calm },
	signupNoticeRateLimiter: {
		consumeKey: async (key: string) => !mocks.told.has(key) && !!mocks.told.add(key)
	}
}));

const {
	requireResendRoom,
	requireResetRoom,
	requireSignupPlace,
	sendWithinResends,
	sendWithinResets,
	takeSignupPlace
} = await import('../signup-room.ts');

beforeEach(() => {
	Object.assign(mocks, { room: true, calm: true, resends: 2, resets: 2 });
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

describe('sendWithinResends', () => {
	it('sends as many as the day has room for', async () => {
		const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
		const send = vi.fn(async () => ({ id: 'sent' }));
		for (let i = 0; i < 3; i++) await sendWithinResends(send);
		expect(send).toHaveBeenCalledTimes(2);
		warn.mockRestore();
	});

	it('keeps the room when nothing was sent, so one address cannot use it up', async () => {
		for (let i = 0; i < 5; i++) await sendWithinResends(async () => ({ skipped: true }));
		expect(mocks.resends).toBe(2);
	});
});

describe('requireResendRoom', () => {
	it('takes nothing while there is room, and refuses by name once there is none', async () => {
		for (let i = 0; i < 5; i++) await requireResendRoom();
		expect(mocks.resends).toBe(2);
		expect(mocks.notice).not.toHaveBeenCalled();

		mocks.resends = 0;
		for (let i = 0; i < 2; i++) {
			await expect(requireResendRoom()).rejects.toMatchObject({ body: { code: 'LINKS_FULL' } });
		}
		expect(mocks.notice.mock.calls.map(([n]) => n.subject)).toEqual([
			'Confirmation links are full for today'
		]);
	});
});

describe('requireResetRoom', () => {
	it('takes nothing while there is room, and says so once there is none', async () => {
		for (let i = 0; i < 5; i++) await requireResetRoom();
		expect(mocks.resets).toBe(2);
		mocks.resets = 0;
		await expect(requireResetRoom()).rejects.toThrow('try again in a few hours');
		expect(mocks.notice.mock.calls.map(([n]) => n.subject)).toEqual([
			'Password resets are full for today'
		]);
	});
});

describe('sendWithinResets', () => {
	it('sends as many as the day has room for, and then tells the operator once', async () => {
		const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
		const send = vi.fn(async () => ({ id: 'sent' }));
		for (let i = 0; i < 4; i++) await sendWithinResets(send);
		expect(send).toHaveBeenCalledTimes(2);
		expect(mocks.notice.mock.calls.map(([n]) => n.subject)).toEqual([
			'Password resets are full for today'
		]);
		// Apart from the links asked for again.
		expect(mocks.resends).toBe(2);
		warn.mockRestore();
	});

	it('keeps the room when nothing was sent', async () => {
		for (let i = 0; i < 5; i++) await sendWithinResets(async () => ({ skipped: true }));
		expect(mocks.resets).toBe(2);
	});
});
