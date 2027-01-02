/**
 * How much may be spent on checking jobs for one account in a UTC day
 * (avoid-work-store.ts). The house pays for those checks, so without a limit
 * someone could keep changing the list and use up the daily budget everyone's
 * AI features share (llm/spend-limit.ts).
 *
 * Counted in tokens, which is what a check costs: one of a long posting against
 * ten kinds of work is many times one of a short posting against a single kind.
 * Counted per account and not per profile, since an account can add profiles.
 * What is over the limit stays unchecked, which costs a job nothing, and goes on
 * the next day. Like the budget itself it fails open: without Redis nobody is
 * held back, and the budget is still there.
 */
import { failOpen } from '../queue/redis-fail-open.js';

/** Six times through the fullest list there is (1,700 jobs), some 70 cents. */
export const DAILY_TOKENS_PER_ACCOUNT = 17_000_000;

/**
 * And for all accounts together, some three dollars: many accounts that each use
 * their share would otherwise take the day's budget from every other feature.
 */
export const DAILY_TOKENS_TOGETHER = 70_000_000;

/**
 * What an account always has, also on such a day: some 160 jobs, two cents. Without
 * it five accounts could use up the whole and switch the checks off for everybody.
 */
export const DAILY_TOKENS_KEPT = 500_000;

/** One hash a day, a field per account. */
const dayKey = () => 'avoid-work:tokens:' + new Date().toISOString().slice(0, 10);

const KEY_TTL_SECONDS = 2 * 86400;

/** The accounts that had their share for today. It is a small one once all of them together had theirs. */
export async function usedUpToday(): Promise<string[]> {
	const counts = await failOpen('[Avoided work] hgetall', 'holding nobody back', (client) =>
		client.hgetall(dayKey())
	);
	const used = Object.entries(counts ?? {}).map(([account, tokens]) => ({
		account,
		tokens: Number(tokens)
	}));
	const together = used.reduce((sum, { tokens }) => sum + tokens, 0);
	const share = together >= DAILY_TOKENS_TOGETHER ? DAILY_TOKENS_KEPT : DAILY_TOKENS_PER_ACCOUNT;
	return used.filter(({ tokens }) => tokens >= share).map(({ account }) => account);
}

/** Count what was used, per account. */
export async function countTokens(used: ReadonlyMap<string, number>): Promise<void> {
	if (used.size === 0) return;
	const key = dayKey();
	await failOpen('[Avoided work] hincrby', 'leaving these checks uncounted', (client) => {
		const batch = client.multi();
		for (const [account, tokens] of used) batch.hincrby(key, account, tokens);
		return batch.expire(key, KEY_TTL_SECONDS).exec();
	});
}
