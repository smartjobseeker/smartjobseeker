/**
 * Plan definitions — OSS version (free tier only).
 * The cloud version overlays this file with full plan definitions and Stripe integration.
 */

export type PlanId = 'explorer' | 'seeker' | 'hunter' | 'contractor';

export interface PlanLimits {
	profiles: number;
	resumeVersions: number; // -1 = unlimited
	creditsPerMonth: number;
	extraCredits: boolean;
	maxDocumentProjects: number; // -1 = unlimited
	maxDocumentBytes: number; // -1 = unlimited
	maxMediaBytes: number; // media library originals; -1 = unlimited
	indexablePosts: boolean; // a blog post may be offered to search engines
}

export interface PlanDefinition {
	id: PlanId;
	name: string;
	description: string;
	priceMonthly: number; // cents
	limits: PlanLimits;
	stripePriceId: string | null;
	usageExample: string[];
}

export const PLAN_LIMITS: Record<PlanId, PlanLimits> = {
	explorer: {
		profiles: -1,
		resumeVersions: -1,
		creditsPerMonth: 999999,
		extraCredits: false,
		maxDocumentProjects: -1,
		maxDocumentBytes: -1,
		maxMediaBytes: -1,
		indexablePosts: true
	},
	seeker: {
		profiles: -1,
		resumeVersions: -1,
		creditsPerMonth: 999999,
		extraCredits: false,
		maxDocumentProjects: -1,
		maxDocumentBytes: -1,
		maxMediaBytes: -1,
		indexablePosts: true
	},
	hunter: {
		profiles: -1,
		resumeVersions: -1,
		creditsPerMonth: 999999,
		extraCredits: false,
		maxDocumentProjects: -1,
		maxDocumentBytes: -1,
		maxMediaBytes: -1,
		indexablePosts: true
	},
	contractor: {
		profiles: -1,
		resumeVersions: -1,
		creditsPerMonth: 999999,
		extraCredits: false,
		maxDocumentProjects: -1,
		maxDocumentBytes: -1,
		maxMediaBytes: -1,
		indexablePosts: true
	}
};

export const CREDIT_COST_EXAMPLES = {};

export function getPlans(): PlanDefinition[] {
	return [
		{
			id: 'explorer',
			name: 'Self-hosted',
			description: 'Full access, self-hosted',
			priceMonthly: 0,
			limits: PLAN_LIMITS.explorer,
			stripePriceId: null,
			usageExample: ['Unlimited profiles', 'Unlimited usage']
		}
	];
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

/** Cloud counts usage under a withdrawn plan against the next one; OSS sells none. */
export function usageCarriedFromWithdrawal(_usedBefore: number, _newAllowance: number): number {
	return 0;
}

export const CARRY_USAGE_DAYS = 30;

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

export interface PlanPrice {
	id: string;
	product?: string | { id?: string; metadata?: Record<string, string> | null } | null;
}

export function planOfPrice(_price: PlanPrice): PlanId | null {
	return null;
}
