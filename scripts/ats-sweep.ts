/**
 * Sweep the ATS boards by hand: fetch every live board, upsert its postings
 * into `ats_postings`, close the postings a complete fetch no longer lists,
 * retire boards that 404, and print what the corpus looks like afterwards.
 *
 * The worker does the same nightly through the `ats-board` queue
 * (`src/lib/server/ats/sweep-job.ts`); both use `src/lib/server/ats/sweep.ts` for the
 * board itself, so the rules live in one place. This script is for a sweep
 * on demand, a single provider, or the corpus summary.
 *
 *   npm run ats:sweep                                   # every live board
 *   npm run ats:sweep -- --provider recruitee --limit 50
 *   npm run ats:sweep -- --concurrency 3 --summary-only
 */
import { parseArgs } from 'node:util';
import { dbDirect as db, sql } from '#lib/server/db/index.ts';
import {
	ATS_PROVIDERS,
	fetcherFor,
	PROVIDER_DELAY_MS,
	type AtsProvider
} from '#lib/server/ats/index.ts';
import {
	analyzePostings,
	freeDiskGb,
	loadBoardsToSweep,
	MIN_FREE_GB,
	PRUNE_CLOSED_AFTER_DAYS,
	PRUNE_PUBLISHED_AFTER_DAYS,
	prunePostings,
	sweepBoard,
	type BoardOutcome,
	type BoardRow
} from '#lib/server/ats/sweep.ts';

const { values: args } = parseArgs({
	options: {
		provider: { type: 'string' },
		limit: { type: 'string' },
		concurrency: { type: 'string', default: '3' },
		// Throttled boards are retried too; the flag stays for old invocations.
		'include-throttled': { type: 'boolean', default: true },
		'summary-only': { type: 'boolean', default: false },
		'min-free-gb': { type: 'string', default: String(MIN_FREE_GB) },
		'no-prune': { type: 'boolean', default: false }
	}
});
const opts = {
	provider: args.provider,
	limit: args.limit === undefined ? undefined : Number(args.limit),
	concurrency: Number(args.concurrency),
	includeThrottled: args['include-throttled'],
	summaryOnly: args['summary-only'],
	minFreeGb: Number(args['min-free-gb']),
	prune: !args['no-prune']
};

interface Tally {
	ok: number;
	gone: number;
	throttled: number;
	closed: number;
	error: number;
	postings: number;
	postingsClosed: number;
}
const tallies: Record<string, Tally> = {};
const tally = (p: string) =>
	(tallies[p] ??= {
		ok: 0,
		gone: 0,
		throttled: 0,
		closed: 0,
		error: 0,
		postings: 0,
		postingsClosed: 0
	});

function count(board: BoardRow, outcome: BoardOutcome) {
	const t = tally(board.provider);
	t[outcome.kind]++;
	if (outcome.kind === 'ok') {
		t.postings += outcome.upserted;
		t.postingsClosed += outcome.closed;
	}
}

/**
 * One queue per provider so a slow provider does not starve the rest, each
 * paced by its own delay, all sharing one concurrency budget. The sleep
 * happens after the slot is released.
 */
async function runPool(
	boards: BoardRow[],
	concurrency: number,
	onProgress: (done: number) => void
) {
	const queues = new Map<string, BoardRow[]>();
	for (const b of boards)
		(queues.get(b.provider) ?? queues.set(b.provider, []).get(b.provider)!).push(b);
	const nextAllowed = new Map<string, number>();
	let done = 0;
	let active = 0;

	await new Promise<void>((resolve) => {
		const pump = () => {
			if (done === boards.length) return resolve();
			while (active < concurrency) {
				const now = Date.now();
				let picked: string | null = null;
				let soonest = Infinity;
				for (const [provider, q] of queues) {
					if (!q.length) continue;
					const at = nextAllowed.get(provider) ?? 0;
					if (at <= now) {
						picked = provider;
						break;
					}
					soonest = Math.min(soonest, at);
				}
				if (!picked) {
					if (soonest !== Infinity && active === 0) setTimeout(pump, soonest - now);
					return;
				}
				const board = queues.get(picked)!.shift()!;
				nextAllowed.set(picked, now + PROVIDER_DELAY_MS[picked as AtsProvider]);
				active++;
				sweepBoard(board)
					.then((outcome) => count(board, outcome))
					.finally(() => {
						active--;
						done++;
						onProgress(done);
						pump();
					});
			}
			// Slots are full or every provider is in its gap; a finishing board
			// or the timer above calls pump again.
			const waits = [...queues].filter(([, q]) => q.length).map(([p]) => nextAllowed.get(p) ?? 0);
			if (active < concurrency && waits.length) {
				setTimeout(pump, Math.max(10, Math.min(...waits) - Date.now()));
			}
		};
		pump();
	});
}

async function printSummary() {
	const rows = async <T>(q: ReturnType<typeof sql>) => (await db.execute(q)).rows as T[];
	console.log('\n== boards');
	console.table(
		await rows(
			sql`SELECT provider, status, count(*)::int AS boards, coalesce(sum(posting_count),0)::int AS postings
			    FROM ats_boards GROUP BY 1,2 ORDER BY 1,2`
		)
	);
	console.log('== postings');
	console.table(
		await rows(
			sql`SELECT b.provider,
			           count(*) FILTER (WHERE p.closed_at IS NULL)::int AS open,
			           count(*) FILTER (WHERE p.closed_at IS NULL AND p.published_at > now() - interval '30 days')::int AS open_30d,
			           count(*) FILTER (WHERE p.closed_at IS NOT NULL)::int AS closed,
			           round(100.0 * count(*) FILTER (WHERE p.salary_min IS NOT NULL) / greatest(count(*),1))::int AS salary_pct,
			           round(100.0 * count(*) FILTER (WHERE p.country_code IS NOT NULL) / greatest(count(*),1))::int AS country_pct,
			           round(100.0 * count(*) FILTER (WHERE p.work_location IS NOT NULL) / greatest(count(*),1))::int AS workloc_pct,
			           percentile_cont(0.5) WITHIN GROUP (ORDER BY length(p.content_text))::int AS median_text
			    FROM ats_postings p JOIN ats_boards b ON b.id = p.board_id GROUP BY 1 ORDER BY 1`
		)
	);
	console.log('== open postings in the last 30 days, by country');
	console.table(
		await rows(
			sql`SELECT coalesce(country_code, '??') AS country, count(*)::int AS postings
			    FROM ats_postings WHERE closed_at IS NULL AND published_at > now() - interval '30 days'
			    GROUP BY 1 ORDER BY 2 DESC LIMIT 15`
		)
	);
	console.log('== remote, open, last 30 days');
	console.table(
		await rows(
			sql`SELECT b.provider, count(*)::int AS remote_30d
			    FROM ats_postings p JOIN ats_boards b ON b.id = p.board_id
			    WHERE p.closed_at IS NULL AND p.work_location = 'remote' AND p.published_at > now() - interval '30 days'
			    GROUP BY 1 ORDER BY 1`
		)
	);
	console.log('== size');
	console.table(
		await rows(
			sql`SELECT pg_size_pretty(pg_total_relation_size('ats_postings')) AS postings_total,
			           pg_size_pretty(pg_relation_size('ats_postings')) AS postings_heap,
			           pg_size_pretty(pg_relation_size('ats_postings_tsv_idx')) AS tsv_index,
			           pg_size_pretty(pg_total_relation_size('ats_boards')) AS boards_total`
		)
	);
}

async function main() {
	if (opts.summaryOnly) {
		await printSummary();
		return;
	}
	const providers = (opts.provider ? [opts.provider] : ATS_PROVIDERS) as AtsProvider[];
	for (const p of providers) fetcherFor(p);
	const free = freeDiskGb();
	if (free < opts.minFreeGb) {
		console.error(
			`${free.toFixed(1)} GB free, under the ${opts.minFreeGb} GB this sweep wants (--min-free-gb). Not sweeping.`
		);
		process.exit(2);
	}
	console.log(`${free.toFixed(1)} GB free`);
	if (opts.prune) {
		const pruned = await prunePostings();
		console.log(
			`pruned ${pruned.closed} postings closed over ${PRUNE_CLOSED_AFTER_DAYS} days ago and ${pruned.old} published over ${PRUNE_PUBLISHED_AFTER_DAYS} days ago`
		);
	}
	const boards = await loadBoardsToSweep({
		providers,
		statuses: opts.includeThrottled ? ['live', 'throttled'] : ['live'],
		limit: opts.limit
	});
	console.log(`${boards.length} boards, concurrency ${opts.concurrency}`);
	const started = Date.now();
	await runPool(boards, opts.concurrency, (done) => {
		if (done % 100 === 0 || done === boards.length) {
			const s = Math.round((Date.now() - started) / 1000);
			console.log(`${done}/${boards.length} boards in ${s}s`, JSON.stringify(tallies));
		}
	});
	console.log(`\nswept ${boards.length} boards in ${Math.round((Date.now() - started) / 1000)}s`);
	console.table(tallies);
	await analyzePostings();
	await printSummary();
}

main()
	.then(() => process.exit(0))
	.catch((err) => {
		console.error(err);
		process.exit(1);
	});
