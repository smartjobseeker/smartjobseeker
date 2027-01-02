/**
 * When the jobs this server finds for somebody pause: on the free plan, two weeks
 * after the last visit, and never on a paid one.
 */
import { afterEach, beforeEach, expect, it, vi } from 'vitest';

const account = vi.hoisted(() => ({
	plan: 'free',
	user: undefined as { last_seen_at: Date | null; createdAt: Date | null } | undefined
}));
vi.mock('#lib/server/billing/subscription.ts', () => ({
	getActiveSubscription: async () => ({ plan: account.plan })
}));
vi.mock('#lib/server/db/index.ts', () => ({
	dbDirect: { query: { users: { findFirst: async () => account.user } } }
}));

import { dailyJobsPauseAt } from '../daily-jobs.ts';

const day = (d: string) => new Date(`${d}T10:00:00Z`);

beforeEach(() => {
	vi.stubEnv('SJS_CORPUS_PICKS', 'on');
	account.plan = 'free';
	account.user = { last_seen_at: day('2027-01-02'), createdAt: day('2026-12-01') };
});
afterEach(() => vi.unstubAllEnvs());

it('is two weeks after the last visit, and moves with every one', async () => {
	expect(await dailyJobsPauseAt('u1')).toEqual(day('2027-01-16'));
	account.user!.last_seen_at = day('2027-01-10');
	expect(await dailyJobsPauseAt('u1')).toEqual(day('2027-01-24'));
});

it('counts from the sign-up for somebody who was not seen since', async () => {
	account.user!.last_seen_at = null;
	expect(await dailyJobsPauseAt('u1')).toEqual(day('2026-12-15'));
});

it('is never on a paid plan, nor where this server finds no jobs', async () => {
	account.plan = 'plus';
	expect(await dailyJobsPauseAt('u1')).toBeNull();
	account.plan = 'free';
	vi.stubEnv('SJS_CORPUS_PICKS', '');
	expect(await dailyJobsPauseAt('u1')).toBeNull();
});

it('is nothing for an account that is gone', async () => {
	account.user = undefined;
	expect(await dailyJobsPauseAt('u1')).toBeNull();
});
