/**
 * Subscription stub — OSS version (always free/explorer plan).
 * The cloud version overlays this file with real Stripe subscription management.
 */

import type { PlanId } from './plans';

/** Cloud's grace for a failed renewal; OSS has no renewals. */
export const PAST_DUE_GRACE_DAYS = 7;

export interface ActiveSubscription {
	plan: PlanId;
	status: string;
	currentPeriodStart: Date | null;
	currentPeriodEnd: Date | null;
	cancelAtPeriodEnd: boolean;
	stripeSubscriptionId: string | null;
	/** Cloud: the lower plan a downgrade moves to when the period ends. */
	pendingPlan: PlanId | null;
}

/**
 * Get the user's active subscription — always returns the free plan in OSS.
 */
export async function getActiveSubscription(_userId: string): Promise<ActiveSubscription> {
	return {
		plan: 'explorer',
		status: 'active',
		currentPeriodStart: null,
		currentPeriodEnd: null,
		cancelAtPeriodEnd: false,
		stripeSubscriptionId: null,
		pendingPlan: null
	};
}

export interface PaymentIssue {
	plan: PlanId;
	accessEndsAt: Date;
}

/** A failed renewal waiting on the user; OSS has no payments to fail. */
export async function getPaymentIssue(_userId: string): Promise<PaymentIssue | null> {
	return null;
}

/**
 * Stripe customer management is not available in the OSS version.
 */
export async function getOrCreateStripeCustomer(
	_userId: string,
	_email: string,
	_name?: string | null
): Promise<string> {
	throw new Error('Billing is not configured. Stripe is only available in the cloud version.');
}

/** Cloud re-reads a Stripe subscription; OSS has none. */
export async function syncSubscriptionFromStripe(_subscriptionId: string): Promise<void> {}

/**
 * Cloud ends the account's Stripe subscriptions before it is deleted, and
 * throws when it cannot; OSS has none to end.
 */
export async function cancelSubscriptionsForAccount(
	_userId: string
): Promise<{ canceled: number }> {
	return { canceled: 0 };
}

/**
 * Cloud takes the person out of the account's Stripe customer when the
 * account is erased, and throws when it cannot; OSS has no customers.
 */
export async function forgetBillingCustomers(
	_userId: string,
	_accountRef: string
): Promise<{ forgotten: number }> {
	return { forgotten: 0 };
}

/** Cloud asks Stripe what a customer is still billed for; OSS has no customers. */
export async function syncLiveSubscriptions(_customerId: string): Promise<number> {
	return 0;
}

/** Cloud closes a customer's open plan Checkout pages; OSS has none. */
export async function expireOpenPlanCheckouts(_customerId: string): Promise<number> {
	return 0;
}

export type PlanChangeResult =
	| { kind: 'changed'; plan: PlanId; pending: boolean; withdrew?: PlanId }
	| { kind: 'scheduled'; plan: PlanId; effectiveAt: Date }
	| { kind: 'kept'; plan: PlanId }
	| { kind: 'same_plan' }
	| { kind: 'no_stripe_subscription' };

export async function changeSubscriptionPlan(
	_userId: string,
	_newPriceId: string
): Promise<PlanChangeResult> {
	return { kind: 'no_stripe_subscription' };
}

export async function reconcileStaleSubscriptions(_options: { graceHours?: number } = {}): Promise<{
	checked: number;
	failed: number;
	expired: number;
}> {
	return { checked: 0, failed: 0, expired: 0 };
}
