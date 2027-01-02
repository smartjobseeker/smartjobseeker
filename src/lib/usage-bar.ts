import type { CreditBalance, EnoughFor } from '#lib/server/billing/credits.ts';

/** What the usage bar needs of a balance. */
type Usage = Pick<CreditBalance, 'used' | 'allowance' | 'extra' | 'extraFull'>;

export interface UsageBar {
	/** How much of the plan is left, 0 to 100. */
	leftPct: number;
	/** The plan is used up and bought usage is being spent: that is the live bar. */
	onExtra: boolean;
	/** What fills the bar, 0 to 100: what is left of the plan, or of the extra usage. */
	width: number;
	color: string;
}

/**
 * The bar on Plan & Usage and the small one in the sidebar: what is left. It starts
 * full and drains. Once the plan is used up it stands for the extra usage that was
 * bought, full again after a purchase; Plan & Usage keeps the plan's empty bar above
 * it. The two are never one percentage because they work differently: a paid plan
 * starts again every month, and extra usage lasts until it is spent.
 */
export function usageBar({ used, allowance, extra, extraFull }: Usage): UsageBar {
	const leftPct =
		allowance > 0
			? Math.min(100, Math.max(0, Math.round(((allowance - used) / allowance) * 100)))
			: 0;
	const onExtra = leftPct === 0 && extra > 0;
	const width = onExtra
		? Math.min(100, Math.max(1, Math.round((extra / Math.max(extra, extraFull)) * 100)))
		: leftPct;
	return {
		leftPct,
		onExtra,
		width,
		color: width <= 10 ? 'bg-red-500' : width <= 25 ? 'bg-amber-500' : 'bg-[var(--dash-primary)]'
	};
}

/** Extra usage in euros, the way it was sold; the user never sees a credit. */
export function extraUsageEuros(credits: number, creditsPerEuro: number): string {
	return `€${(credits / creditsPerEuro).toFixed(2)}`;
}

/** "about 120 more jobs or 25 letters": one or the other. Null when it is not one job. */
export function enoughForWords({ jobs, letters }: EnoughFor): string | null {
	if (jobs < 1) return null;
	const more = `about ${jobs.toLocaleString('en-US')} more ${jobs === 1 ? 'job' : 'jobs'}`;
	if (letters < 1) return more;
	return `${more} or ${letters.toLocaleString('en-US')} ${letters === 1 ? 'letter' : 'letters'}`;
}
