/**
 * Tell the user once when background work stops for want of credits.
 *
 * The scheduler skips a saved search, and the matcher skips a profile, when
 * the account's balance has run out (worker.ts). Before this the only trace
 * was a line in the worker log: the user saw new jobs stop coming and had no
 * way to tell a spent plan from a broken app. Now one notification says what
 * stopped and when it starts again: once per credit period when the plan is
 * spent, once per day when the daily cap is what stops them. The free plan's
 * credits don't start again, so there it says what goes on.
 *
 * A Redis key, kept until the limit lifts, marks the notice as sent, because
 * both callers run every few minutes for as long as the balance stays empty.
 * When Redis cannot answer, nothing is sent: a missed notice beats one on
 * every scheduler tick.
 */

import { createNotification } from '#lib/server/notifications.ts';
import { failOpen } from '#lib/server/queue/redis-fail-open.ts';
import type { CreditBalance } from '#lib/server/billing/credits.ts';
import { plansForSale } from '#lib/server/billing/plans.ts';

export const OUT_OF_CREDITS_NOTIFICATION_TYPE = 'credits_used_up';

type NoticeBalance = Pick<
	CreditBalance,
	| 'used'
	| 'allowance'
	| 'extra'
	| 'period'
	| 'periodEnd'
	| 'renews'
	| 'usedToday'
	| 'dailyLimit'
	| 'dayEnd'
> &
	Partial<Pick<CreditBalance, 'failedPause' | 'freePlanPause'>>;

/**
 * How long the notice about the free plan holds. Somebody who adds extra usage and
 * uses that up as well hears of it again, and nobody hears it every day.
 */
const FREE_PLAN_NOTICE_DAYS = 30;

export interface OutOfCreditsNotice {
	/** Redis key marking this notice as sent, one per limit and period. */
	key: string;
	/** When the limit lifts, and with it the key. */
	liftsAt: Date;
	title: string;
	message: string;
}

/**
 * Which limit stopped the account, and what to tell its owner. The daily cap
 * wins when today has less left than the plan, as in `outOfCreditsMessage`
 * (billing/credits.ts), which answers the same question for a refused request.
 */
export function outOfCreditsNotice(
	userId: string,
	balance: NoticeBalance,
	now: Date = new Date()
): OutOfCreditsNotice {
	// Failed model calls have a daily limit of their own, and matching and imports
	// a share of it (billing/credits.ts). Past either these stop, whatever the plan
	// holds.
	if (balance.failedPause) {
		return {
			key: `credits-notice:${userId}:failed:${balance.dayEnd.toISOString().slice(0, 10)}`,
			liftsAt: balance.dayEnd,
			title: 'Too many AI requests failed today',
			message:
				'Your saved searches and job matching are paused until 00:00 UTC. Failed requests cost nothing, so your plan is untouched.'
		};
	}

	const planLeft = Math.max(0, balance.allowance - balance.used) + balance.extra;
	if (balance.freePlanPause && planLeft > 0) {
		return {
			key: `credits-notice:${userId}:free-plan:${balance.dayEnd.toISOString().slice(0, 10)}`,
			liftsAt: balance.dayEnd,
			title: 'The free plan has used its AI for today',
			message:
				"Your saved searches and job matching are paused until 00:00 UTC. The limit is for all free accounts together, and what's left of your plan is still there."
		};
	}
	const dayLeft =
		balance.dailyLimit > 0
			? Math.max(0, balance.dailyLimit - balance.usedToday)
			: Number.POSITIVE_INFINITY;

	if (dayLeft < planLeft) {
		return {
			key: `credits-notice:${userId}:day:${balance.dayEnd.toISOString().slice(0, 10)}`,
			liftsAt: balance.dayEnd,
			title: "You've reached today's usage limit",
			message:
				"Your saved searches and job matching are paused until 00:00 UTC. What's left of your plan is still there."
		};
	}

	if (!balance.periodEnd) {
		return {
			key: `credits-notice:${userId}:period:${balance.period}`,
			liftsAt: new Date(now.getTime() + FREE_PLAN_NOTICE_DAYS * 86_400_000),
			title: "You've used what the free plan comes with",
			message:
				'Your saved searches are paused. Your daily jobs go on, and so do tracking, editing and PDFs.' +
				(plansForSale() ? ' For more, see Plan & Usage.' : '')
		};
	}

	const until = balance.periodEnd.toLocaleDateString('en-GB', {
		day: 'numeric',
		month: 'long',
		timeZone: 'UTC'
	});
	return {
		key: `credits-notice:${userId}:period:${balance.period}`,
		liftsAt: balance.periodEnd,
		title: "You've used up your plan for this month",
		message: `Your saved searches are paused${balance.renews ? ` until ${until}, when your plan starts again` : ''}. Your daily jobs go on. Plan & Usage shows what you used.`
	};
}

/**
 * Send the notice unless it went out already for this limit and period.
 * Returns whether it was sent. Never throws: the caller is the scheduler or
 * the matcher, and a notice must not stop either.
 */
export async function notifyOutOfCredits(
	userId: string,
	balance: NoticeBalance,
	now: Date = new Date()
): Promise<boolean> {
	const notice = outOfCreditsNotice(userId, balance, now);
	const ttlSeconds = Math.max(60, Math.ceil((notice.liftsAt.getTime() - now.getTime()) / 1000));

	const claimed = await failOpen('[Out of credits] set', 'not sending the notice', (client) =>
		client.set(notice.key, '1', 'EX', ttlSeconds, 'NX')
	);
	if (claimed !== 'OK') return false;

	try {
		await createNotification({
			userId,
			type: OUT_OF_CREDITS_NOTIFICATION_TYPE,
			title: notice.title,
			message: notice.message,
			link: '/billing'
		});
		return true;
	} catch (error) {
		console.warn(`[Out of credits] notification for ${userId} failed:`, error);
		// Let the next tick try again.
		await failOpen('[Out of credits] del', 'the notice waits for the limit to lift', (client) =>
			client.del(notice.key)
		);
		return false;
	}
}
