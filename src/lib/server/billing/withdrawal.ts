/**
 * Withdrawing from a purchase — OSS version (nothing to withdraw from).
 * Self-hosted sells nothing, so no purchase carries a right of withdrawal.
 * The cloud version overlays this with the withdrawal button's server side:
 * the statement, its acknowledgement, and the refund that follows.
 */

import type { PassPeriod } from './passes';
import type { PlanId } from './plans';

export const WITHDRAWAL_DAYS = 14;

export interface WithdrawablePurchase {
	id: number;
	plan: PlanId;
	title: string;
	purchasedAt: Date;
	withdrawUntil: Date;
}

export interface RefundLine {
	paymentIntent: string;
	invoice?: string;
	amount: number;
	currency: string;
}

export type WithdrawalStatus = 'open' | 'refunded' | 'no_refund';

export interface WithdrawalView {
	id: number;
	plan: PlanId;
	title: string;
	purchasedAt: Date;
	submittedAt: Date;
	email: string | null;
	status: WithdrawalStatus;
}

export type SubmitResult =
	{ ok: true; withdrawal: WithdrawalView } | { ok: false; reason: 'not_withdrawable' };

export interface InvoiceForRefund {
	id: string;
	status: string | null;
	currency: string;
	total: number;
	amount_paid: number;
	lines: { data: { amount: number; period: { start: number; end: number } }[] };
}

export interface Acknowledgement {
	name: string;
	email: string;
	title: string;
	purchasedAt: Date;
	submittedAt: Date;
	timeZone?: string | null;
}

export function withinWithdrawalPeriod(_purchasedAt: Date, _now: Date = new Date()): boolean {
	return false;
}

export async function getWithdrawablePurchases(
	_userId: string,
	_now: Date = new Date()
): Promise<WithdrawablePurchase[]> {
	return [];
}

export async function listWithdrawals(_userId: string): Promise<WithdrawalView[]> {
	return [];
}

export function refundDue(_invoices: InvoiceForRefund[], _at: Date): RefundLine[] {
	return [];
}

export function passRefundDue(
	_payment: { id: string; amount: number; currency: string },
	_period: PassPeriod,
	_at: Date
): RefundLine[] {
	return [];
}

export function balanceDue(
	_invoices: InvoiceForRefund[],
	_at: Date
): { invoice: string; amount: number; currency: string }[] {
	return [];
}

export function formatMoney(amount: number, currency: string): string {
	return `${currency.toUpperCase()} ${amount}`;
}

export function supportAddress(): string | null {
	return null;
}

export function withdrawalAcknowledgementHtml(
	_a: Acknowledgement,
	_baseUrl: string,
	_support: string | null
): string {
	return '';
}

export async function submitWithdrawal(_input: {
	userId: string;
	purchaseId: number;
	name: string;
}): Promise<SubmitResult> {
	return { ok: false, reason: 'not_withdrawable' };
}

export function withdrawalNotice(_row: unknown, _problems: string[] = []): string {
	return '';
}

export async function settleWithdrawalsForPayment(_paymentIntentId: string): Promise<void> {}

export async function followUpWithdrawals(_now: Date = new Date()): Promise<{
	pending: number;
	settled: number;
	reminded: number;
	failed: number;
}> {
	return { pending: 0, settled: 0, reminded: 0, failed: 0 };
}
