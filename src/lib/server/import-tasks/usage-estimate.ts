/**
 * About how much of a plan a set of imports takes, for whoever approves them.
 *
 * In shares of the plan's month and in euros, as the Plan & Usage page speaks:
 * a user never sees a credit. An upper figure: it takes every run to bring in
 * all the jobs it may, where a repeat run mostly meets jobs already held.
 */
import { getBalance } from '#lib/server/billing/credits.ts';
import { CREDIT_COST_EXAMPLES, getExtraUsage } from '#lib/server/billing/plans.ts';

export interface PlannedImport {
	/** The most jobs one run brings in. */
	jobs: number;
	isFeed: boolean;
	runNow: boolean;
	/** Null when it is not put on a schedule. */
	intervalHours: number | null;
}

const HOURS_A_MONTH = 30 * 24;

type CostExamples = Partial<Record<'importLocal' | 'importFeed', { avgCredits: number }>>;

function shareWords(share: number): string {
	if (share >= 1.5)
		return `up to about ${Math.round(share * 10) / 10} times the plan's monthly usage`;
	const percent = Math.round(share * 100);
	return `${percent < 1 ? 'less than 1' : `up to about ${percent}`}% of the plan's monthly usage`;
}

/** Null on an install that counts no usage. */
export async function usageEstimate(
	userId: string,
	imports: PlannedImport[]
): Promise<string | null> {
	const { importLocal, importFeed } = CREDIT_COST_EXAMPLES as CostExamples;
	if (!importLocal || !importFeed) return null;
	const { allowance } = await getBalance(userId);
	if (allowance <= 0) return null;

	const cost = (task: PlannedImport) =>
		(task.jobs * (task.isFeed ? importFeed : importLocal).avgCredits) / 100;
	const sum = (of: (task: PlannedImport) => number) =>
		imports.reduce((total, task) => total + of(task), 0);
	const now = sum((task) => (task.runNow ? cost(task) : 0));
	const monthly = sum((task) =>
		task.intervalHours ? (cost(task) * HOURS_A_MONTH) / task.intervalHours : 0
	);

	const parts = [
		now > 0 ? `running now takes ${shareWords(now / allowance)}` : null,
		monthly > 0 ? `the schedule takes ${shareWords(monthly / allowance)}, every month` : null
	].filter(Boolean);
	if (parts.length === 0) return null;
	const said = parts.join(', and ');
	const sentences = [`${said[0].toUpperCase()}${said.slice(1)}.`];
	if (monthly > 0)
		sentences.push('A repeat run skips jobs already imported, so it often takes less.');

	const over = Math.max(now, monthly) - allowance;
	const extra = getExtraUsage();
	if (over > 0) {
		sentences.push(
			'What goes past the plan needs extra usage' +
				(extra
					? ` (about €${Math.ceil(over / extra.creditsPerEuro)}${monthly > now ? ' a month' : ''})`
					: '') +
				'. Without it, imports stop once the plan is used up' +
				(monthly > 0 ? ', and the schedule goes on when it renews.' : '.')
		);
	}
	return sentences.join(' ');
}
