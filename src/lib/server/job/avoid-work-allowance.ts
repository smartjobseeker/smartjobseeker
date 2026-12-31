/**
 * How many jobs may be checked for one account in a UTC day
 * (avoid-work-store.ts). The house pays for those checks, so without a limit
 * someone could keep changing the list and use up the daily budget everyone's
 * AI features share (llm/spend-limit.ts).
 *
 * Counted per account and not per profile, since an account can add profiles.
 * What is over the limit stays unchecked, which costs a job nothing, and goes on
 * the next day. Like the budget itself it fails open: without Redis nobody is
 * held back, and the budget is still there.
 */
import { failOpen } from '../queue/redis-fail-open.js';

/** Six times through the fullest list there is (1,700 jobs), some 70 cents. */
export const DAILY_CHECKS_PER_ACCOUNT = 10_000;

/** One hash a day, a field per account. */
const dayKey = () => 'avoid-work:checks:' + new Date().toISOString().slice(0, 10);

const KEY_TTL_SECONDS = 2 * 86400;

/** The accounts that had their checks for today. */
export async function accountsOverAllowance(): Promise<string[]> {
	const counts = await failOpen('[Avoided work] hgetall', 'holding nobody back', (client) =>
		client.hgetall(dayKey())
	);
	return Object.entries(counts ?? {})
		.filter(([, count]) => Number(count) >= DAILY_CHECKS_PER_ACCOUNT)
		.map(([account]) => account);
}

/** Count the calls made for these jobs, one entry per call, by whose job it was. */
export async function countChecks(accounts: string[]): Promise<void> {
	if (accounts.length === 0) return;
	const perAccount = new Map<string, number>();
	for (const account of accounts) perAccount.set(account, (perAccount.get(account) ?? 0) + 1);
	const key = dayKey();
	await failOpen('[Avoided work] hincrby', 'leaving these checks uncounted', (client) => {
		const batch = client.multi();
		for (const [account, count] of perAccount) batch.hincrby(key, account, count);
		return batch.expire(key, KEY_TTL_SECONDS).exec();
	});
}
