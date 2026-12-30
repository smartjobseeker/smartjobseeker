/**
 * Exchange rates, and the stored pay and requirement fits.
 */
import { dbDirect as db } from '#lib/server/db/index.ts';
import { fx_rates as fxRatesTable } from '#lib/server/db/schema.ts';
import { refreshPayFit } from '#lib/server/salary/pay-fit-store.ts';
import { refreshPreferenceFit } from '#lib/server/job/preference-fit-store.ts';
import { refreshRequirementFit } from '#lib/server/jobs/requirement-fit.ts';
import type { ReportFailure } from './periodic-jobs.ts';
import type { WorkerRuntime } from './runtime.ts';

// FX rate refresh configuration. Frankfurter is a free, keyless, ECB-backed API.
const FX_REFRESH_HOURS = parseInt(process.env.SJS_FX_REFRESH_HOURS || '12', 10);

const FX_API_URL = process.env.SJS_FX_API_URL || 'https://api.frankfurter.dev/v1/latest?base=EUR';

// ============================================================================
// FX Rate Refresh
// ============================================================================

/**
 * Refresh currency exchange rates into the fx_rates singleton row.
 *
 * The DB row is the single source of truth for salary currency conversion (read
 * by the app). On any fetch/parse failure we deliberately DON'T touch the row, so
 * the app keeps serving the last successfully-fetched rates — a down API degrades
 * to "slightly stale", never to wrong or empty. We only ever write real data.
 */
async function refreshFxRates(): Promise<void> {
	try {
		const res = await fetch(FX_API_URL, {
			signal: AbortSignal.timeout(15_000)
		});
		if (!res.ok) {
			console.error(`❌ [FX Rates] API returned ${res.status}; keeping last rates`);
			return;
		}

		const data = (await res.json()) as {
			base?: string;
			rates?: Record<string, number>;
		};
		if (!data.rates || typeof data.rates !== 'object') {
			console.error('❌ [FX Rates] Unexpected API response shape; keeping last rates');
			return;
		}

		const base = data.base || 'EUR';
		// The API omits the base currency from `rates`; add it explicitly as 1.
		const rates: Record<string, number> = { [base]: 1, ...data.rates };

		await db
			.insert(fxRatesTable)
			.values({
				id: 1,
				base,
				rates,
				updated_at: new Date()
			})
			.onConflictDoUpdate({
				target: fxRatesTable.id,
				set: { base, rates, updated_at: new Date() }
			});

		console.log(`💱 [FX Rates] Updated ${Object.keys(rates).length} currencies (base ${base})`);
	} catch (err) {
		console.error(
			'❌ [FX Rates] Refresh failed; keeping last rates:',
			err instanceof Error ? err.message : String(err)
		);
	}
}

/**
 * Work out every match's pay ratio again (`job_matches.pay_ratio`, see
 * salary/pay-fit-store.ts). It depends on the exchange rates, so it runs right
 * after each refresh of them, and it is also how a deploy backfills the column:
 * the job runs when the worker starts. Writes only the rows that changed.
 */
async function refreshAllPayFit(failed: ReportFailure): Promise<void> {
	try {
		const { checked, changed } = await refreshPayFit({ all: true });
		console.log(`💶 [Pay fit] Checked ${checked} match(es) with pay, updated ${changed}`);
	} catch (err) {
		failed(err);
		console.error(
			'❌ [Pay fit] Refresh failed; ratios keep their last values:',
			err instanceof Error ? err.message : String(err)
		);
	}
}

/**
 * Then every match's preference fit (`job_matches.preference_fit`, see
 * job/preference-fit-store.ts), which reads the pay ratio. This run is also
 * how a deploy backfills the column, and how a moved home address or a
 * re-scraped posting reaches the total.
 */
async function refreshAllPreferenceFit(failed: ReportFailure): Promise<void> {
	try {
		const { checked, changed } = await refreshPreferenceFit({ all: true });
		console.log(`🧭 [Preference fit] Checked ${checked} match(es), updated ${changed}`);
	} catch (err) {
		failed(err);
		console.error(
			'❌ [Preference fit] Refresh failed; totals keep their last values:',
			err instanceof Error ? err.message : String(err)
		);
	}
}

export async function startFxRefresh(rt: WorkerRuntime): Promise<void> {
	console.log(`💱 [FX Rates] Starting (refresh: ${FX_REFRESH_HOURS}h)`);

	// Refresh once immediately so a fresh DB is populated shortly after boot.
	// The pay ratios follow, whether or not the rates came through: a failed
	// fetch keeps the last rates, and the ratios still need their first run.
	await rt.periodicJobs.start({
		name: 'FX rates',
		intervalMs: FX_REFRESH_HOURS * 60 * 60 * 1000,
		runAtStart: true,
		run: async (failed) => {
			await refreshFxRates();
			await refreshAllPayFit(failed);
			await refreshAllPreferenceFit(failed);
		}
	});
}

/**
 * Judge every match's formal requirements again (`job_matches.requirement_misses`,
 * see `jobs/requirement-fit.ts`). A save in the editor judges its own
 * profile at once; this catches the writes that go round it (an import, a
 * resume merge), and it is how a deploy backfills the column for postings
 * already read. Writes only the rows that changed, and calls no model.
 */
const REQUIREMENT_FIT_HOURS = 6;

export async function startRequirementFitRefresh(rt: WorkerRuntime): Promise<void> {
	await rt.periodicJobs.start({
		name: 'Requirement fit',
		intervalMs: REQUIREMENT_FIT_HOURS * 60 * 60 * 1000,
		runAtStart: 'background',
		run: async (failed) => {
			try {
				const { checked, changed } = await refreshRequirementFit({ all: true });
				console.log(`🎓 [Requirement fit] Checked ${checked} match(es), updated ${changed}`);
			} catch (err) {
				failed(err);
				console.error(
					'❌ [Requirement fit] Refresh failed; matches keep their last misses:',
					err instanceof Error ? err.message : String(err)
				);
			}
		}
	});
}
