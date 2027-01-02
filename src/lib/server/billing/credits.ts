/**
 * Credit system stub — OSS version (unlimited, no charging).
 * The cloud version overlays this file with real credit tracking and Stripe billing.
 *
 * All operations are free in the OSS version. The API surface is identical
 * so that feature endpoints don't need any changes.
 */

// ---------------------------------------------------------------------------
// Cost calculations (pure math — kept in OSS for shared use)
// ---------------------------------------------------------------------------

/**
 * What a call's tokens cost in credits (1 credit per 10k tokens). Cloud weighs
 * the costlier models and what they write more; the stub charges nothing anyway.
 */
export function tokensToCost(
	usage: { inputTokens: number; totalTokens: number },
	_provider?: string,
	_model?: string
): number {
	return Math.ceil(usage.totalTokens / 10000);
}

/** Calculate scraping credit cost */
export interface ScrapeCostParams {
	jobCount: number;
	browserTimeSeconds: number;
	usedAutoLogin: boolean;
}

export function calculateScrapeCost(params: ScrapeCostParams): number {
	let cost = 2;
	cost += params.jobCount;
	const timeUnits = Math.ceil(params.browserTimeSeconds / 30);
	cost += timeUnits;
	if (params.usedAutoLogin) cost += 3;
	return cost;
}

// ---------------------------------------------------------------------------
// Balance (always unlimited in OSS)
// ---------------------------------------------------------------------------

export interface CreditBalance {
	plan: string;
	used: number;
	/** The part of `used` that is the last period's overdraft. */
	carried: number;
	allowance: number;
	extra: number;
	/** What `extra` was right after the last purchase, less refunds: a full bar. */
	extraFull: number;
	creditsPerEuro: number;
	available: number;
	period: string;
	periodEnd: Date;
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
		plan: 'explorer',
		used: 0,
		carried: 0,
		allowance: 999999,
		extra: 0,
		extraFull: 0,
		creditsPerEuro: 100,
		available: 999999,
		period: now.toISOString().split('T')[0],
		periodEnd,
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

/** What to tell someone whose balance has run out. OSS has no limits to name. */
export function outOfCreditsMessage(_balance: CreditBalance): string {
	return "You've used up your plan for this month. Add extra usage or upgrade on the Plan & Usage page.";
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
