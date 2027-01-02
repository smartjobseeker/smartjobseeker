/**
 * A plan for a fixed time — OSS version (nothing is sold, so there is none).
 * The cloud version overlays this with what Checkout sells next to the monthly plan.
 */

import type { PlanId } from './plans';

export interface PassPurchase {
	userId: string;
	customerId: string | null;
	paymentIntent: string;
	plan: PlanId;
	priceId: string;
	months: number;
}

export interface PassPeriod {
	start: Date;
	end: Date;
}

export async function grantPass(
	_purchase: PassPurchase,
	_now: Date = new Date()
): Promise<PassPeriod> {
	throw new Error('Billing is not configured. Plans are only sold in the cloud version.');
}

export async function upcomingPass(
	_userId: string,
	_now: Date = new Date()
): Promise<PassPeriod | null> {
	return null;
}

export async function passUntil(_userId: string, _now: Date = new Date()): Promise<Date | null> {
	return null;
}

export async function startWaitingPasses(_userId: string, _now: Date = new Date()): Promise<void> {}

export async function followPassPayment(
	_paymentIntentId: string,
	_taken: { reversed: number; paid: number | null }
): Promise<'unknown' | 'unchanged' | 'ended' | 'restored'> {
	return 'unknown';
}
