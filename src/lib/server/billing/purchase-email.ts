/**
 * Purchase confirmation stub — OSS version (sends nothing).
 * Self-hosted has no checkout, so there is no purchase to confirm. The cloud
 * version overlays this with the email that confirms a purchase and the
 * withdrawal waiver given at checkout.
 */

import type { PassPeriod } from './passes';

export type PlanRuns = 'monthly' | PassPeriod;

export interface PurchaseConfirmation {
	userId: string;
	item: string;
	amountCents?: number;
	runs?: PlanRuns;
	waiverVersion: string | null;
	ref: string;
	withdrawable?: boolean;
}

export interface PurchaseConfirmationContent {
	item: string;
	amount?: string;
	runs?: PlanRuns;
	waiver: { version: string; text: string | null } | null;
	baseUrl: string;
	withdrawable?: boolean;
	cancellation?: { html: string; termsVersion: string } | null;
	at?: Date;
}

export function purchaseConfirmationHtml(_content: PurchaseConfirmationContent): string {
	return '';
}

export async function sendPurchaseConfirmation(_p: PurchaseConfirmation): Promise<void> {}
