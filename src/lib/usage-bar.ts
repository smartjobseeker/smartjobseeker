import type { CreditBalance } from '#lib/server/billing/credits.ts';

/** What the usage bar needs of a balance. */
type Usage = Pick<CreditBalance, 'used' | 'allowance' | 'extra' | 'extraFull'>;

export interface UsageBar {
	/** How much of the plan's allowance is used, 0 to 100. */
	usedPct: number;
	/** The plan is used up and bought usage is being spent: that is the live bar. */
	onExtra: boolean;
	/** How much of the extra usage is left, 0 to 100. */
	extraPct: number;
	/** What fills the bar, 0 to 100: the plan filling up, or extra usage running out. */
	width: number;
	color: string;
}

/**
 * The bar on Plan & Usage and the small one in the sidebar. It fills up with
 * the plan's allowance. Once that is used up it stands for the extra usage that
 * was bought, full after a purchase and draining from there; Plan & Usage keeps
 * the plan's full bar above it. The two are never one percentage because they
 * work differently: the plan starts again every month, and extra usage lasts
 * until it is spent.
 */
export function usageBar({ used, allowance, extra, extraFull }: Usage): UsageBar {
	const usedPct =
		allowance > 0 ? Math.min(100, Math.max(0, Math.round((used / allowance) * 100))) : 0;
	const onExtra = usedPct >= 100 && extra > 0;
	const extraPct =
		extra > 0
			? Math.min(100, Math.max(1, Math.round((extra / Math.max(extra, extraFull)) * 100)))
			: 0;
	const spentPct = onExtra ? 100 - extraPct : usedPct;
	return {
		usedPct,
		onExtra,
		extraPct,
		width: onExtra ? extraPct : usedPct,
		color:
			spentPct >= 90 ? 'bg-red-500' : spentPct >= 75 ? 'bg-amber-500' : 'bg-[var(--dash-primary)]'
	};
}

/** Extra usage in euros, the way it was sold; the user never sees a credit. */
export function extraUsageEuros(credits: number, creditsPerEuro: number): string {
	return `€${(credits / creditsPerEuro).toFixed(2)}`;
}
