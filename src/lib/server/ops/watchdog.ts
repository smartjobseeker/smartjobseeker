/**
 * The operator's watchdog: looks at the things that break quietly and tells
 * someone. GlitchTip sees exceptions; it does not see a queue that stopped
 * moving, a run that has hung for three hours, every scheduled run failing on
 * our side, a matcher loop that stopped scoring, a nightly clean-up or account
 * erasure that failed and was only logged, the LLM bill heading for the
 * daily cap, a provider refusing calls over its own bill, a job site whose
 * search form keeps refusing a filter, or one whose jobs can't be read any more. Those are what this checks, every few minutes, from inside the worker.
 *
 * What it cannot see is itself: a dead worker, or a dead box, runs no
 * watchdog. That is /api/health's job, read by something outside (see
 * docs/OPS-MONITORING.md in sjs-ops, or any uptime pinger pointed at it).
 *
 * Three parts, kept apart so the rules can be tested without Redis or a
 * database:
 * - `collectSignals` reads the numbers;
 * - `evaluateSignals` turns numbers into firing alerts, pure;
 * - `Watchdog` remembers what has fired, so an alert goes out once when it
 *   starts, again every REMIND_MS while it lasts, and once when it clears.
 *   That memory is in process: a worker restart forgets it and re-announces
 *   whatever is still firing, once, which is the right failure.
 */

import { sql } from 'drizzle-orm';
import type { Queue } from 'bullmq';
import { db } from '#lib/server/db/index.ts';
import { getEnv } from '#lib/tools/get-env.ts';
import { config } from '#lib/server/config.ts';
import { spentTodayUsd } from '#lib/server/llm/spend-limit.ts';
import { recentProviderRefusals, type ProviderRefusal } from '#lib/server/llm/provider-refusals.ts';
import { getDesktopQueue, getFeedQueue } from '#lib/server/queue/scraper-queue.ts';
import { getAtsBoardQueue } from '#lib/server/queue/ats-board-queue.ts';
import { getCorpusMatchQueue } from '#lib/server/queue/corpus-match-queue.ts';
import { getRescrapeQueue } from '#lib/server/queue/rescrape-queue.ts';
import { getSearchFormProbeQueue } from '#lib/server/queue/search-form-probe-queue.ts';
import { getMatchQueue } from '#lib/server/queue/match-queue.ts';
import { matcherLastBeatAgeMs } from '#lib/server/job/matcher-state.ts';
import { AUTH_SETUP_FAILURE_KINDS } from '#lib/import-tasks/failure-kinds.ts';
import type { FailingJob } from '#lib/server/worker/periodic-jobs.ts';
import { filterLabel } from '#lib/import-tasks/filter-outcome.ts';
import { type FilterMiss, readFilterMisses } from '#lib/server/import-runs/filter-outcome.ts';
import { readSitesNotRead, type UnreadSite } from '#lib/server/import-runs/unread-jobs.ts';
import { sendOpsNotice, type OpsNotice } from './notify';

/** How often the worker runs a check. */
export const WATCHDOG_INTERVAL_MS = 5 * 60_000;

/** A still-firing alert is repeated this often. */
export const REMIND_MS = 6 * 60 * 60_000;

/** For what is worth fixing but breaks nothing meanwhile. */
export const REMIND_SLOW_MS = 7 * 24 * 60 * 60_000;

export interface QueueSignal {
	name: string;
	/** Jobs ready to run and not yet picked up (waiting + prioritized). */
	waiting: number;
	/** Age of the oldest of those, in minutes, or null when there are none. */
	oldestWaitingMin: number | null;
}

export interface Signals {
	queues: QueueSignal[];
	/** Runs still `running` past the stuck threshold. */
	stuckRuns: { count: number; oldestMin: number | null };
	/**
	 * Scheduled runs that finished inside the failure window. `ourFailures`
	 * leaves out the failures that are the user's to fix (sign-in problems)
	 * or nobody's (their device was off), which are not an operator alert.
	 */
	scheduledRuns: { finished: number; ourFailures: number; byKind: Record<string, number> };
	llm: { spentUsd: number; limitUsd: number };
	/** The latest billing refusal per provider inside the refusal window. */
	providerRefusals: ProviderRefusal[];
	/**
	 * Minutes since the matcher loop last beat; null when no beat is on record.
	 * Left out (undefined) when it has not been read yet, which is not an alert.
	 */
	matcherBeatMin?: number | null;
	/** The worker's recurring jobs whose latest cycle failed. */
	failingJobs?: FailingJob[];
	/** Filters the job sites' search forms would not take. */
	filterMisses?: FilterMiss[];
	/** Job sites where imports open jobs and can't read them. */
	sitesNotRead?: UnreadSite[];
}

export interface Thresholds {
	queueWaiting: number;
	queueAgeMin: number;
	stuckRunMin: number;
	failureWindowMin: number;
	failureMinCount: number;
	failureRate: number;
	llmSpendFraction: number;
	providerRefusalWindowMin: number;
	/** Optional so a caller's fixed set of thresholds keeps working; 15 when left out. */
	matcherSilentMin?: number;
	/** Runs in a row that miss a filter before anyone is told; 3 when left out. */
	filterMissRuns?: number;
}

const DEFAULT_MATCHER_SILENT_MIN = 15;

/** One miss is often a popup that opened late. */
const DEFAULT_FILTER_MISS_RUNS = 3;

/** One such run can be a slow evening at the site. */
const NOT_READ_RUNS = 2;

/**
 * Queues that are filled in one go and worked off over hours. The nightly
 * sweep puts every board (about 12,200) on `ats-board` and takes about an
 * hour, and `corpus-match` gets one job per profile, which share one pace for
 * reading postings, so the general limits (50 waiting, 45 minutes) fired every
 * night on a queue doing exactly what it should. For these, depth is not a
 * signal at all, and the oldest job may wait as long as a whole batch
 * reasonably takes. Past that it has stalled.
 */
export const BATCH_QUEUE_AGE_MIN: Readonly<Record<string, number>> = {
	'ats-board': 240,
	'corpus-match': 360
};

function numberEnv(name: string, fallback: number): number {
	const n = Number(getEnv(name, String(fallback)));
	return Number.isFinite(n) ? n : fallback;
}

/**
 * Defaults, each overridable from the environment. The stuck-run line sits
 * well past the slowest run dev has seen (p99 and max both 34 minutes over 60
 * days, measured 2026-11-16).
 */
export function thresholdsFromEnv(): Thresholds {
	return {
		queueWaiting: numberEnv('SJS_ALERT_QUEUE_WAITING', 50),
		queueAgeMin: numberEnv('SJS_ALERT_QUEUE_AGE_MIN', 45),
		stuckRunMin: numberEnv('SJS_ALERT_STUCK_RUN_MIN', 90),
		failureWindowMin: numberEnv('SJS_ALERT_FAILURE_WINDOW_MIN', 180),
		failureMinCount: numberEnv('SJS_ALERT_FAILURE_MIN_COUNT', 3),
		failureRate: numberEnv('SJS_ALERT_FAILURE_RATE', 0.5),
		llmSpendFraction: numberEnv('SJS_ALERT_LLM_SPEND_FRACTION', 0.8),
		// Three checks: long enough that a blocked provider, which the matcher
		// retries every few minutes, keeps it firing; short enough that it clears
		// soon after the limit is raised.
		providerRefusalWindowMin: numberEnv('SJS_ALERT_PROVIDER_REFUSAL_WINDOW_MIN', 15),
		// The loop beats before every profile and every job, so a quarter of an
		// hour of silence is a loop that stopped, not one busy with a backlog.
		matcherSilentMin: numberEnv('SJS_ALERT_MATCHER_SILENT_MIN', DEFAULT_MATCHER_SILENT_MIN),
		filterMissRuns: numberEnv('SJS_ALERT_FILTER_MISS_RUNS', DEFAULT_FILTER_MISS_RUNS)
	};
}

/** A job that runs more often than this gets to try again before anyone is told. */
const RETRIES_SOON_MS = 60 * 60_000;
/** How long such a job may keep failing first. */
const FAILING_JOB_GRACE_MS = 30 * 60_000;

export interface FiringAlert {
	/** Stable identity: the same condition keeps the same key while it lasts. */
	key: string;
	summary: string;
	detail: string;
	/** How often to repeat it while it lasts; REMIND_MS when left out. */
	remindMs?: number;
}

/** Failure kinds that are not ours to act on. */
const NOT_OUR_FAILURES: readonly string[] = [
	...AUTH_SETUP_FAILURE_KINDS,
	'device_unavailable',
	'device_owner_only'
];

export function evaluateSignals(
	s: Signals,
	t: Thresholds,
	now: number = Date.now()
): FiringAlert[] {
	const alerts: FiringAlert[] = [];

	for (const q of s.queues) {
		const batchAgeMin = BATCH_QUEUE_AGE_MIN[q.name];
		const ageMin = batchAgeMin ?? t.queueAgeMin;
		if (batchAgeMin === undefined && q.waiting >= t.queueWaiting) {
			alerts.push({
				key: `queue-depth:${q.name}`,
				summary: `Queue ${q.name} has ${q.waiting} jobs waiting`,
				detail: `${q.waiting} waiting (alert at ${t.queueWaiting}). Is its worker running and picking jobs up?`
			});
		}
		if (q.oldestWaitingMin !== null && q.oldestWaitingMin >= ageMin) {
			alerts.push({
				key: `queue-age:${q.name}`,
				summary: `Queue ${q.name}: oldest job waiting ${Math.round(q.oldestWaitingMin)} min`,
				detail: `The oldest ready job in ${q.name} has waited ${Math.round(q.oldestWaitingMin)} minutes (alert at ${ageMin}). A hung run can hold a queue; check the active jobs.`
			});
		}
	}

	const silentMin = t.matcherSilentMin ?? DEFAULT_MATCHER_SILENT_MIN;
	if (
		s.matcherBeatMin === null ||
		(s.matcherBeatMin !== undefined && s.matcherBeatMin >= silentMin)
	) {
		const since =
			s.matcherBeatMin === null
				? 'has no heartbeat on record'
				: `last beat ${Math.round(s.matcherBeatMin)} min ago`;
		alerts.push({
			key: 'matcher-silent',
			summary: `The matcher loop ${since}`,
			detail: `The loop that scores new jobs beats before every profile and every job, and ${since} (alert at ${silentMin} minutes). New imports are not being scored. Check the worker log for a matcher cycle that never returned.`
		});
	}

	if (s.stuckRuns.count > 0) {
		alerts.push({
			key: 'stuck-runs',
			summary: `${s.stuckRuns.count} run(s) running over ${t.stuckRunMin} min`,
			detail: `${s.stuckRuns.count} search_task_runs row(s) still 'running' after ${t.stuckRunMin} minutes, the oldest for ${Math.round(s.stuckRuns.oldestMin ?? 0)} minutes. A hung run blocks its device's queue.`
		});
	}

	const { finished, ourFailures, byKind } = s.scheduledRuns;
	if (ourFailures >= t.failureMinCount && finished > 0 && ourFailures / finished >= t.failureRate) {
		const kinds = Object.entries(byKind)
			.sort((a, b) => b[1] - a[1])
			.map(([k, n]) => `${k}: ${n}`)
			.join(', ');
		alerts.push({
			key: 'scheduled-run-failures',
			summary: `${ourFailures} of ${finished} scheduled runs failed on our side`,
			detail: `In the last ${t.failureWindowMin} minutes, ${ourFailures} of ${finished} finished scheduled runs failed for a reason that is not the user's sign-in or an offline device. By kind: ${kinds || 'none recorded'}.`
		});
	}

	for (const job of s.failingJobs ?? []) {
		// A daily job's next try is a day away, so its first failure counts. One
		// that runs every few minutes may only have met a restarting database.
		const retriesSoon = job.intervalMs < RETRIES_SOON_MS;
		if (retriesSoon && now - job.since < FAILING_JOB_GRACE_MS) continue;
		alerts.push({
			key: `job-failing:${job.name}`,
			summary: `Background job failing: ${job.name}`,
			detail: `Failing since ${new Date(job.since).toISOString()}: ${job.error}\n\nIt runs every ${job.intervalMs >= 60 * 60_000 ? `${Math.round(job.intervalMs / 3_600_000)} hours` : `${Math.round(job.intervalMs / 60_000)} minutes`}. The worker log has the full error. This clears once a run gets through.`
		});
	}

	// Only the sites everyone is offered: one a user added is theirs, and its
	// name has no place in an alert. One alert per site, whatever it misses.
	const missRuns = t.filterMissRuns ?? DEFAULT_FILTER_MISS_RUNS;
	const missesBySite = new Map<number, FilterMiss[]>();
	for (const miss of s.filterMisses ?? []) {
		if (!miss.published || miss.inARow < missRuns) continue;
		missesBySite.set(miss.platformId, [...(missesBySite.get(miss.platformId) ?? []), miss]);
	}
	for (const [platformId, misses] of missesBySite) {
		const site = misses[0].platformName;
		alerts.push({
			key: `filters-missed:${platformId}`,
			summary: `Imports from ${site} keep missing a filter`,
			detail:
				misses
					.map((m) => `${filterLabel(m.selection)}, missed by the last ${m.inARow} runs.`)
					.join('\n') +
				`\n\nFix it, or list it as not offered on the site's page under Admin, Job Platforms. Users see no warning for this.`,
			remindMs: REMIND_SLOW_MS
		});
	}

	for (const site of s.sitesNotRead ?? []) {
		if (site.inARow < NOT_READ_RUNS) continue;
		alerts.push({
			key: `jobs-unread:${site.platformId}`,
			summary: `Imports from ${site.platformName} can't read most jobs`,
			detail: `The last ${site.inARow} runs opened jobs and could not read most of them. The site has probably changed its job page. The runs bring in few jobs or none until it is fixed.`
		});
	}

	const { spentUsd, limitUsd } = s.llm;
	if (limitUsd > 0) {
		if (spentUsd >= limitUsd) {
			alerts.push({
				key: 'llm-spend-limit',
				summary: `LLM daily limit reached: $${spentUsd.toFixed(2)} of $${limitUsd.toFixed(2)}`,
				detail: `Every AI feature is refusing until 00:00 UTC (SJS_LLM_DAILY_LIMIT_USD). Find what spent it before raising the limit.`
			});
		} else if (spentUsd >= limitUsd * t.llmSpendFraction) {
			alerts.push({
				key: 'llm-spend-high',
				summary: `LLM spend at ${Math.round((spentUsd / limitUsd) * 100)}% of the daily limit`,
				detail: `$${spentUsd.toFixed(2)} of $${limitUsd.toFixed(2)} spent today (UTC). At the limit every AI feature stops until midnight UTC.`
			});
		}
	}

	for (const r of s.providerRefusals) {
		alerts.push({
			key: `llm-provider-refused:${r.provider}`,
			summary: `${r.provider} is refusing model calls over billing`,
			detail: `The provider answered with a quota or spend-limit error (last at ${new Date(r.at).toISOString()}): ${r.message}\n\nCheck its spend limit and balance in the provider's console. Until then the matcher pauses and nothing fails over to another provider. This clears ${t.providerRefusalWindowMin} minutes after the last refusal, which can also mean nothing called that provider since.`
		});
	}

	return alerts;
}

/** The queues worth watching, by name. Built lazily: each opens a connection. */
function watchedQueues(): Array<[string, () => Queue]> {
	return [
		['scraper-desktop', getDesktopQueue],
		['feed-import', getFeedQueue],
		['ats-board', getAtsBoardQueue],
		['corpus-match', getCorpusMatchQueue],
		['rescrape', getRescrapeQueue],
		['search-form-probe', getSearchFormProbeQueue],
		// A person pressed "match this now" and is waiting on it.
		['matcher', getMatchQueue]
	] as Array<[string, () => Queue]>;
}

async function queueSignal(name: string, queue: Queue, now: number): Promise<QueueSignal> {
	const [waiting, oldestWait, oldestPrio] = await Promise.all([
		queue.getJobCountByTypes('waiting', 'prioritized'),
		queue.getJobs(['waiting'], 0, 0, true),
		queue.getJobs(['prioritized'], 0, 0, true)
	]);
	const stamps = [...oldestWait, ...oldestPrio]
		.map((j) => j?.timestamp)
		.filter((ts): ts is number => typeof ts === 'number');
	const oldest = stamps.length ? Math.min(...stamps) : null;
	return {
		name,
		waiting,
		oldestWaitingMin: oldest === null ? null : (now - oldest) / 60_000
	};
}

/**
 * Reads everything the rules look at. `previous` is the last check's reading:
 * what cannot be read this time keeps its value from there, since a failed read
 * says nothing about the condition. Read as "nothing wrong", it sent a
 * "Cleared", and the same alert again at the next check.
 */
export async function collectSignals(
	t: Thresholds,
	now: number = Date.now(),
	previous?: Signals
): Promise<Signals> {
	const queues = await Promise.all(
		watchedQueues().map(async ([name, get]) => {
			try {
				return await queueSignal(name, get(), now);
			} catch (err) {
				console.warn(`[Ops] Could not read queue ${name}:`, err);
				return (
					previous?.queues.find((q) => q.name === name) ?? {
						name,
						waiting: 0,
						oldestWaitingMin: null
					}
				);
			}
		})
	);

	const stuck = await db.execute<{ count: string; oldest_min: string | null }>(sql`
		SELECT count(*) AS count,
		       EXTRACT(EPOCH FROM (now() - min(started_at))) / 60 AS oldest_min
		FROM search_task_runs
		WHERE status = 'running'
		  AND started_at < now() - make_interval(mins => ${t.stuckRunMin})
	`);

	const runs = await db.execute<{ failure_kind: string | null; status: string; n: string }>(sql`
		SELECT status, failure_kind, count(*) AS n
		FROM search_task_runs
		WHERE triggered_by = 'scheduler'
		  AND finished_at > now() - make_interval(mins => ${t.failureWindowMin})
		GROUP BY status, failure_kind
	`);

	let finished = 0;
	let ourFailures = 0;
	const byKind: Record<string, number> = {};
	for (const row of runs.rows) {
		const n = Number(row.n);
		finished += n;
		if (row.status !== 'error') continue;
		const kind = row.failure_kind ?? 'unknown';
		if (NOT_OUR_FAILURES.includes(kind)) continue;
		ourFailures += n;
		byKind[kind] = (byKind[kind] ?? 0) + n;
	}

	let matcherBeatMin = previous?.matcherBeatMin;
	try {
		const age = await matcherLastBeatAgeMs(now);
		matcherBeatMin = age === null ? null : age / 60_000;
	} catch (err) {
		console.warn('[Ops] Could not read the matcher heartbeat:', err);
	}

	let filterMisses = previous?.filterMisses;
	try {
		filterMisses = await readFilterMisses();
	} catch (err) {
		console.warn('[Ops] Could not read the missed filters:', err);
	}

	let sitesNotRead = previous?.sitesNotRead;
	try {
		sitesNotRead = await readSitesNotRead();
	} catch (err) {
		console.warn('[Ops] Could not read the sites that are not read:', err);
	}

	const stuckRow = stuck.rows[0];
	return {
		queues,
		matcherBeatMin,
		filterMisses,
		sitesNotRead,
		stuckRuns: {
			count: Number(stuckRow?.count ?? 0),
			oldestMin: stuckRow?.oldest_min == null ? null : Number(stuckRow.oldest_min)
		},
		scheduledRuns: { finished, ourFailures, byKind },
		llm: { spentUsd: await spentTodayUsd(), limitUsd: config.llmDailyLimitUsd },
		providerRefusals: await recentProviderRefusals(t.providerRefusalWindowMin * 60_000, now)
	};
}

/**
 * Turns the firing set of each check into notices: new, reminder, cleared.
 * `notify` is injectable for tests.
 */
export class Watchdog {
	/** key → when it was last announced. */
	private active = new Map<string, { alert: FiringAlert; lastSentAt: number }>();
	/** What the last check read, for what the next one cannot. */
	private lastSignals: Signals | undefined;

	/** @param failingJobs reads the worker's job registry (`PeriodicJobs.failing`). */
	constructor(
		private readonly notify: (n: OpsNotice) => Promise<void> = sendOpsNotice,
		private readonly failingJobs: () => FailingJob[] = () => []
	) {}

	async apply(firing: FiringAlert[], now: number = Date.now()): Promise<void> {
		const seen = new Set<string>();
		for (const alert of firing) {
			seen.add(alert.key);
			const prev = this.active.get(alert.key);
			if (!prev) {
				this.active.set(alert.key, { alert, lastSentAt: now });
				await this.notify({ subject: alert.summary, body: alert.detail });
			} else if (now - prev.lastSentAt >= (alert.remindMs ?? REMIND_MS)) {
				this.active.set(alert.key, { alert, lastSentAt: now });
				await this.notify({ subject: `Still: ${alert.summary}`, body: alert.detail });
			} else {
				prev.alert = alert;
			}
		}
		for (const [key, { alert }] of this.active) {
			if (seen.has(key)) continue;
			this.active.delete(key);
			await this.notify({
				subject: `Cleared: ${alert.summary}`,
				body: 'This condition is no longer firing.'
			});
		}
	}

	/** Keys currently firing, for logs and tests. */
	firing(): string[] {
		return [...this.active.keys()];
	}

	/** One full check: read, evaluate, notify. */
	async check(t: Thresholds = thresholdsFromEnv()): Promise<void> {
		const signals = await collectSignals(t, Date.now(), this.lastSignals);
		this.lastSignals = signals;
		await this.apply(evaluateSignals({ ...signals, failingJobs: this.failingJobs() }, t));
	}
}
