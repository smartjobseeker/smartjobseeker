/**
 * Plan definitions — OSS version (free tier only).
 * The cloud version overlays this file with full plan definitions and Stripe integration.
 */

export type PlanId = 'free' | 'plus';

export interface PlanLimits {
	profiles: number;
	resumeVersions: number; // -1 = unlimited
	credits: number; // what the plan comes with: every month when paid, once when free
	extraCredits: boolean;
	maxDocumentProjects: number; // -1 = unlimited
	maxDocumentBytes: number; // -1 = unlimited
	maxStorageBytes: number; // every file the account stores (server/uploads/usage.ts); -1 = unlimited
	indexablePosts: boolean; // a blog post may be offered to search engines
}

/** Cloud: the plan for a fixed time, paid once and over by itself. */
export interface PlanPass {
	months: number;
	price: number; // cents, for the whole time
	stripePriceId: string | null;
}

export interface PlanDefinition {
	id: PlanId;
	name: string;
	description: string;
	priceMonthly: number; // cents
	limits: PlanLimits;
	stripePriceId: string | null;
	pass: PlanPass | null;
	/** What it gives, for the plan's card. */
	includes: string[];
}

const UNLIMITED: PlanLimits = {
	profiles: -1,
	resumeVersions: -1,
	credits: 999999,
	extraCredits: false,
	maxDocumentProjects: -1,
	maxDocumentBytes: -1,
	maxStorageBytes: -1,
	indexablePosts: true
};

export const PLAN_LIMITS: Record<PlanId, PlanLimits> = { free: UNLIMITED, plus: UNLIMITED };

/** About what a job and a letter cost in cloud's credits; OSS counts none. */
export const CREDITS_PER_JOB = 0;
export const CREDITS_PER_LETTER = 0;

export const CREDIT_COST_EXAMPLES = {};

export function getPlans(): PlanDefinition[] {
	return [
		{
			id: 'free',
			name: 'Self-hosted',
			description: 'Full access, self-hosted',
			priceMonthly: 0,
			limits: PLAN_LIMITS.free,
			stripePriceId: null,
			pass: null,
			includes: ['Everything, with no limit on usage']
		}
	];
}

/** How a mail or a list names the plan for a fixed time; only cloud sells one. */
export function passTitle(plan: PlanDefinition): string {
	return `the ${plan.name} plan`;
}

/** Cloud sells plans once Stripe is set up; self-hosted sells none. */
export function plansForSale(): boolean {
	return false;
}

/** Money on top of the plan; cloud sells it, self-hosted has no billing. */
export interface ExtraUsage {
	creditsPerEuro: number;
	amountsEuro: number[];
	stripePriceId: string;
}

/** The unit price of extra usage, in cents. Checkout sells a quantity of it. */
export const EXTRA_USAGE_UNIT_CENTS = 100;

export function getExtraUsage(): ExtraUsage | null {
	return null;
}

/** Cloud gives an unpaid renewal a share of its allowance; OSS has no renewals. */
export function unpaidPeriodAllowance(
	planAllowance: number,
	_graceDays: number,
	_periodDays: number
): number {
	return planAllowance;
}

/** Cloud prorates a mid-period upgrade's allowance; OSS has one plan. */
export function allowanceAfterPlanChange(
	_stored: number,
	planAllowance: number,
	_remaining: number
): number {
	return planAllowance;
}

export function planFromPriceId(_priceId: string): PlanId | null {
	return null;
}

/** The plan a stored name stands for, or null when no plan is called that. */
export function planNamed(name: string | null | undefined): PlanId | null {
	return name && name in PLAN_LIMITS ? (name as PlanId) : null;
}

export interface PlanPrice {
	id: string;
	product?: string | { id?: string; metadata?: Record<string, string> | null } | null;
}

export function planOfPrice(_price: PlanPrice): PlanId | null {
	return null;
}
