import { beforeEach, describe, expect, it, vi } from 'vitest';

const createNotification = vi.fn();
const redis = { set: vi.fn(), del: vi.fn() };

vi.mock('#lib/server/notifications.ts', () => ({
	createNotification: (...args: unknown[]) => createNotification(...args)
}));
vi.mock('#lib/server/queue/redis-fail-open.ts', () => ({
	failOpen: (_what: string, _fallback: string, run: (client: typeof redis) => Promise<unknown>) =>
		run(redis)
}));

const sold = vi.hoisted(() => ({ plans: true }));
vi.mock('#lib/server/billing/plans.ts', () => ({ plansForSale: () => sold.plans }));

import { notifyOutOfCredits, outOfCreditsNotice } from '../out-of-credits-notice';

const now = new Date('2026-12-18T10:00:00Z');
const spentPlan = {
	used: 1_000,
	allowance: 1_000,
	extra: 0,
	period: '2026-12-01',
	periodEnd: new Date('2026-12-31T00:00:00Z'),
	renews: true,
	usedToday: 40,
	dailyLimit: 10_000,
	dayEnd: new Date('2026-12-19T00:00:00Z')
};

describe('outOfCreditsNotice', () => {
	it('names the plan and when it starts again when the plan is spent', () => {
		const notice = outOfCreditsNotice('u1', spentPlan);
		expect(notice.key).toBe('credits-notice:u1:period:2026-12-01');
		expect(notice.liftsAt).toEqual(spentPlan.periodEnd);
		expect(notice.title).toMatch(/used up/);
		expect(notice.message).toContain('until 31 December, when your plan starts again');
		expect(notice.message).toContain('Your daily jobs go on');
		// In the last month of a plan nothing starts again.
		expect(outOfCreditsNotice('u1', { ...spentPlan, renews: false }).message).not.toContain(
			'31 December'
		);
	});

	it('says what goes on when the free plan is used up, whose usage does not come again', () => {
		const free = { ...spentPlan, period: 'once', periodEnd: null, renews: false };
		const notice = outOfCreditsNotice('u1', free, now);
		expect(notice.key).toBe('credits-notice:u1:period:once');
		// Said again after a month to somebody who added extra usage and used that too.
		expect(notice.liftsAt).toEqual(new Date('2027-01-17T10:00:00Z'));
		expect(notice.title).toBe("You've used what the free plan comes with");
		expect(notice.message).toMatch(/Your daily jobs go on.*For more, see Plan & Usage/);
		sold.plans = false;
		expect(outOfCreditsNotice('u1', free, now).message).not.toContain('For more');
		sold.plans = true;
	});

	it('names the daily cap when today has less left than the plan', () => {
		const notice = outOfCreditsNotice('u1', {
			...spentPlan,
			used: 10_000,
			allowance: 50_000,
			usedToday: 10_000
		});
		expect(notice.key).toBe('credits-notice:u1:day:2026-12-19');
		expect(notice.liftsAt).toEqual(spentPlan.dayEnd);
		expect(notice.message).toContain('00:00 UTC');
	});

	it('names the free plan when that is what stopped it, until the day is over', () => {
		const paused = { ...spentPlan, used: 0, freePlanPause: true };
		expect(outOfCreditsNotice('u1', paused)).toMatchObject({
			key: expect.stringContaining(':free-plan:'),
			liftsAt: paused.dayEnd,
			title: 'The free plan has used its AI for today'
		});
		expect(outOfCreditsNotice('u1', { ...spentPlan, freePlanPause: true }).key).toContain(
			':period:'
		);
	});

	it.each(['all', 'background'] as const)('names failed calls that paused %s', (failedPause) => {
		const failed = { ...spentPlan, used: 0, failedPause };
		const notice = outOfCreditsNotice('u1', failed);
		expect(notice.key).toBe('credits-notice:u1:failed:2026-12-19');
		expect(notice.liftsAt).toEqual(spentPlan.dayEnd);
		expect(notice.title).toMatch(/failed/);
		expect(outOfCreditsNotice('u1', { ...failed, failedPause: null }).key).not.toContain(
			':failed:'
		);
	});

	it('treats a daily limit of 0 as no cap', () => {
		const notice = outOfCreditsNotice('u1', { ...spentPlan, dailyLimit: 0, usedToday: 0 });
		expect(notice.key).toContain(':period:');
	});
});

describe('notifyOutOfCredits', () => {
	beforeEach(() => {
		createNotification.mockReset();
		redis.set.mockReset();
		redis.del.mockReset();
	});

	it('sends once, keeping the key until the limit lifts', async () => {
		redis.set.mockResolvedValueOnce('OK');
		expect(await notifyOutOfCredits('u1', spentPlan, now)).toBe(true);
		expect(redis.set).toHaveBeenCalledWith(
			'credits-notice:u1:period:2026-12-01',
			'1',
			'EX',
			(spentPlan.periodEnd.getTime() - now.getTime()) / 1000,
			'NX'
		);
		expect(createNotification).toHaveBeenCalledWith(
			expect.objectContaining({ userId: 'u1', type: 'credits_used_up', link: '/billing' })
		);
	});

	it('sends nothing when the key is already there, or Redis cannot answer', async () => {
		redis.set.mockResolvedValueOnce(null);
		expect(await notifyOutOfCredits('u1', spentPlan, now)).toBe(false);
		expect(createNotification).not.toHaveBeenCalled();
	});

	it('gives the key back when the notification cannot be written', async () => {
		redis.set.mockResolvedValueOnce('OK');
		createNotification.mockRejectedValueOnce(new Error('db down'));
		const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
		expect(await notifyOutOfCredits('u1', spentPlan, now)).toBe(false);
		expect(redis.del).toHaveBeenCalledWith('credits-notice:u1:period:2026-12-01');
		warn.mockRestore();
	});
});
