/**
 * Credit system stub — OSS version (unlimited, no charging).
 * The cloud version overlays this file with real credit tracking and Stripe billing.
 *
 * All operations are free in the OSS version. The API surface is identical
 * so that feature endpoints don't need any changes.
 */

import { estimateProviderCostUsd } from './provider-costs';
import type { PlanId } from './plans';

// ---------------------------------------------------------------------------
// Cost calculations (pure math — kept in OSS for shared use)
// ---------------------------------------------------------------------------

/** What a credit is worth in model calls. */
export const CREDIT_USD = 0.0015;

/** An amount as the database keeps it, to four decimals. */
export function roundCredits(amount: number): number {
	return Math.round(amount * 10_000) / 10_000;
}

/**
 * What a call costs in credits: what it costs by the price list. The stub charges
 * nothing with it, but the amount is kept with the call (`ai_chats.credits_charged`).
 * Nothing for a model without a price, such as one that runs on your own machine.
 */
export function tokensToCost(
	usage: { inputTokens: number; totalTokens: number; cachedInputTokens?: number },
	provider?: string,
	model?: string
): number {
	const written = Math.max(0, usage.totalTokens - usage.inputTokens);
	const usd = estimateProviderCostUsd(
		provider ?? '',
		model ?? '',
		usage.totalTokens - written,
		written,
		usage.cachedInputTokens ?? 0
	);
	return roundCredits((usd ?? 0) / CREDIT_USD);
}

// ---------------------------------------------------------------------------
// Balance (always unlimited in OSS)
// ---------------------------------------------------------------------------

export interface CreditBalance {
	plan: PlanId;
	used: number;
	/** The part of `used` that is the last period's overdraft. */
	carried: number;
	allowance: number;
	extra: number;
	/** What `extra` was right after the last purchase, less refunds: a full bar. */
	extraFull: number;
	creditsPerEuro: number;
	available: number;
	/** What is left, in the two things people do most. Null where usage isn't counted. */
	enoughFor: EnoughFor | null;
	period: string;
	/** Cloud: null for the free plan, whose credits have no month. */
	periodEnd: Date | null;
	/** Whether the credits come again at `periodEnd`. */
	renews: boolean;
	usedToday: number;
	/** The most one day may use; 0 means no daily limit. */
	dailyLimit: number;
	dayEnd: Date;
	/** Credits of failed calls since 00:00 UTC, which cost nothing. */
	failedToday: number;
	/**
	 * What today's failed calls have paused: everything, only matching and imports,
	 * or nothing. The middle one is answered only to a caller that asked for
	 * background work, whose `available` it sets to 0.
	 */
	failedPause: FailedPause;
	/** The free plan's share of the day's AI budget is used up, and this account is on it. */
	freePlanPause: boolean;
}

export type FailedPause = 'all' | 'background' | null;

/** About how many jobs to import and match, or how many letters: one or the other. */
export interface EnoughFor {
	jobs: number;
	letters: number;
}

/** The period key of a plan whose credits are given once. */
export const FREE_PERIOD = 'once';

/**
 * About what matching one job costs, in credits, or null where credits are not
 * counted. A page that brings jobs in uses it to say what matching them will
 * cost before the person commits to it (profile export and import).
 */
export const MATCH_CREDITS_ESTIMATE: number | null = null;

/**
 * Get the user's current credit balance — always unlimited in OSS. `background`
 * asks for matching, imports and relayed mail (llm/background-work.ts).
 */
export async function getBalance(
	_userId: string,
	_opts: { background?: boolean } = {}
): Promise<CreditBalance> {
	const now = new Date();
	const periodEnd = new Date(now.getTime() + 30 * 86400000);
	return {
		plan: 'free',
		used: 0,
		carried: 0,
		allowance: 999999,
		extra: 0,
		extraFull: 0,
		creditsPerEuro: 100,
		available: 999999,
		enoughFor: null,
		period: now.toISOString().split('T')[0],
		periodEnd,
		renews: true,
		usedToday: 0,
		dailyLimit: 0,
		dayEnd: periodEnd,
		failedToday: 0,
		failedPause: null,
		freePlanPause: false
	};
}

/**
 * Hold part of what all free accounts together may spend in a day while a call of
 * this account runs. Answers how to let go of it, or null when there is no room.
 * OSS has no such share.
 */
export async function holdFreePlanShare(_userId: string): Promise<(() => Promise<void>) | null> {
	return async () => {};
}

/**
 * Cloud counts here what the service paid for an account's own jobs (the first
 * batch and the daily ones), which the person is not charged. OSS counts nothing.
 */
export async function countHouseCall(
	_userId: string,
	_costUsd: number | null | undefined
): Promise<void> {}

/** Whether the service may go on paying for an account's jobs today. Always, in OSS. */
export async function freePlanHasRoom(
	_userId: string,
	_opts: { nightly?: boolean } = {}
): Promise<boolean> {
	return true;
}

/** What to tell someone whose balance has run out. OSS has no limits to name. */
export function outOfCreditsMessage(_balance: CreditBalance): string {
	return "You've used up your plan for this month.";
}

// ---------------------------------------------------------------------------
// Credit operations (all no-ops in OSS)
// ---------------------------------------------------------------------------

/** Charge credits — no-op in OSS. */
export async function chargeCredits(
	_userId: string,
	_amount: number,
	_operation: string,
	_description?: string,
	_metadata?: Record<string, unknown>
): Promise<void> {
	// No-op: no credit tracking in OSS
}

/**
 * Count failed model calls against a daily limit, and answer whether it is
 * reached — no-op in OSS.
 */
export async function countFailedCredits(
	_userId: string,
	_amount: number,
	_opts: { background?: boolean; costUsd?: number | null } = {}
): Promise<boolean> {
	return false;
}

/** Cloud records the Stripe payment and fills the wallet here; OSS has no payments. */
export async function grantCreditPurchase(_params: {
	userId: string;
	stripePaymentIntentId: string;
	packType: string;
	amountCents: number;
	credits: number;
	description?: string;
	metadata?: Record<string, unknown>;
}): Promise<boolean> {
	return true;
}

/** Cloud counts the account's purchases of extra usage here; OSS sells none. */
export async function getTopUps(_userId: string): Promise<{ count: number; lastCents: number }> {
	return { count: 0, lastCents: 0 };
}

/** Pure math, shared with the cloud version. */
export function creditsForCents(
	purchase: { amount_cents: number; credits: number },
	cents: number
): number {
	if (purchase.amount_cents <= 0) return 0;
	const part = Math.min(Math.max(cents, 0), purchase.amount_cents);
	return Math.round((purchase.credits * part) / purchase.amount_cents);
}

export type PurchaseReversal =
	| { status: 'unknown' }
	| { status: 'unchanged' }
	| { status: 'reversed'; credits: number; shortfall: number }
	| { status: 'restored'; credits: number };

/** Cloud takes refunded credits back out of the wallet here; OSS has no payments. */
export async function reverseCreditPurchase(_params: {
	stripePaymentIntentId: string;
	reversedCents: number;
	reason: 'refund' | 'dispute';
}): Promise<PurchaseReversal> {
	return { status: 'unknown' };
}

/** Row shape of a credit-transaction record (matches `credit_transactions` schema). */
export interface CreditTransaction {
	id: number;
	user_id: string;
	amount: number;
	balance_after: number | null;
	operation: string;
	description: string | null;
	metadata: unknown;
	created_at: Date;
}

/** Get recent credit transactions — always empty in OSS. */
export async function getRecentTransactions(
	_userId: string,
	_limit = 20
): Promise<CreditTransaction[]> {
	return [];
}
