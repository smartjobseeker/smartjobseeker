import { describe, expect, it, vi } from 'vitest';
import {
	REMIND_MS,
	Watchdog,
	evaluateSignals,
	type FiringAlert,
	type Signals,
	type Thresholds
} from '../watchdog';

const t: Thresholds = {
	queueWaiting: 50,
	queueAgeMin: 45,
	stuckRunMin: 90,
	failureWindowMin: 180,
	failureMinCount: 3,
	failureRate: 0.5,
	llmSpendFraction: 0.8,
	providerRefusalWindowMin: 15
};

function quiet(): Signals {
	return {
		queues: [{ name: 'feed-import', waiting: 0, oldestWaitingMin: null }],
		stuckRuns: { count: 0, oldestMin: null },
		scheduledRuns: { finished: 10, ourFailures: 0, byKind: {} },
		llm: { spentUsd: 1, limitUsd: 25 },
		providerRefusals: []
	};
}

const keys = (s: Signals) => evaluateSignals(s, t).map((a) => a.key);

describe('evaluateSignals', () => {
	it('fires on a daily job at once, and on a frequent one only when it keeps failing', () => {
		const now = Date.UTC(2026, 11, 26, 8);
		const job = (name: string, intervalMin: number, failingMin: number) => ({
			name,
			intervalMs: intervalMin * 60_000,
			since: now - failingMin * 60_000,
			error: 'deadlock detected'
		});
		const s = quiet();
		s.failingJobs = [job('Account erasure', 24 * 60, 1), job('ATS sweep', 15, 29)];
		const [alert, ...rest] = evaluateSignals(s, t, now);
		expect(alert.key).toBe('job-failing:Account erasure');
		expect(alert.detail).toContain('deadlock detected');
		expect(alert.detail).toContain('every 24 hours');
		expect(rest).toEqual([]);

		s.failingJobs = [job('ATS sweep', 15, 30)];
		expect(evaluateSignals(s, t, now).map((a) => a.key)).toEqual(['job-failing:ATS sweep']);
	});

	it('tells about a site whose jobs could not be read twice in a row', () => {
		const s = quiet();
		s.sitesNotRead = [
			{ platformId: 9, platformName: 'Acme Jobs', inARow: 2 },
			{ platformId: 10, platformName: 'Other Jobs', inARow: 1 }
		];
		const alerts = evaluateSignals(s, t);
		expect(alerts.map((a) => a.key)).toEqual(['jobs-unread:9']);
		expect(alerts[0].summary).toContain('Acme Jobs');
	});

	it('tells about a site that keeps missing a filter, once per site', () => {
		const miss = (selection: string, inARow: number, over = {}) => ({
			platformId: 9,
			platformName: 'Acme Jobs',
			published: true,
			selection,
			runs: inARow,
			missed: inARow,
			inARow,
			lastAt: new Date(),
			...over
		});
		const s = quiet();
		s.filterMisses = [
			miss('work_location=remote', 3),
			miss('work_location=hybrid', 4),
			miss('time_posted=past_week', 2),
			miss('work_location=remote', 5, { platformId: 10, published: false })
		];
		const alerts = evaluateSignals(s, t);
		expect(alerts.map((a) => a.key)).toEqual(['filters-missed:9']);
		expect(alerts[0].detail).toContain('Remote');
		expect(alerts[0].detail).toContain('last 4 runs');
		expect(alerts[0].remindMs).toBeGreaterThan(REMIND_MS);
	});

	it('fires nothing on a quiet system', () => {
		expect(keys(quiet())).toEqual([]);
	});

	it('fires on queue depth and on queue age separately', () => {
		const s = quiet();
		s.queues = [
			{ name: 'feed-import', waiting: 50, oldestWaitingMin: 2 },
			{ name: 'rescrape', waiting: 1, oldestWaitingMin: 46 }
		];
		expect(keys(s)).toEqual(['queue-depth:feed-import', 'queue-age:rescrape']);
	});

	it('lets a nightly batch queue be deep and slow, and fires once it has stalled', () => {
		const s = quiet();
		// The sweep an hour in: thousands waiting, the oldest for an hour.
		s.queues = [
			{ name: 'ats-board', waiting: 12_200, oldestWaitingMin: 60 },
			{ name: 'corpus-match', waiting: 300, oldestWaitingMin: 200 }
		];
		expect(keys(s)).toEqual([]);

		s.queues = [
			{ name: 'ats-board', waiting: 9_000, oldestWaitingMin: 240 },
			{ name: 'corpus-match', waiting: 300, oldestWaitingMin: 360 }
		];
		expect(keys(s)).toEqual(['queue-age:ats-board', 'queue-age:corpus-match']);
	});

	it('fires when the matcher loop has gone silent or has no beat on record', () => {
		const s = quiet();
		s.matcherBeatMin = 3;
		expect(keys(s)).toEqual([]);
		s.matcherBeatMin = 15;
		expect(keys(s)).toEqual(['matcher-silent']);
		s.matcherBeatMin = null;
		expect(keys(s)).toEqual(['matcher-silent']);
		// A heartbeat that could not be read is not an alert.
		s.matcherBeatMin = undefined;
		expect(keys(s)).toEqual([]);
		// The threshold is a setting.
		s.matcherBeatMin = 20;
		expect(evaluateSignals(s, { ...t, matcherSilentMin: 30 })).toEqual([]);
	});

	it('fires on a stuck run', () => {
		const s = quiet();
		s.stuckRuns = { count: 1, oldestMin: 140 };
		expect(keys(s)).toEqual(['stuck-runs']);
	});

	it('needs both the count and the rate before calling failures ours', () => {
		const s = quiet();
		s.scheduledRuns = { finished: 4, ourFailures: 2, byKind: { infrastructure: 2 } };
		expect(keys(s)).toEqual([]); // 50%, but only two

		s.scheduledRuns = { finished: 20, ourFailures: 3, byKind: { infrastructure: 3 } };
		expect(keys(s)).toEqual([]); // three, but 15%

		s.scheduledRuns = { finished: 5, ourFailures: 3, byKind: { infrastructure: 3 } };
		expect(keys(s)).toEqual(['scheduled-run-failures']);
	});

	it('warns near the LLM limit and says so once it is reached', () => {
		const s = quiet();
		s.llm = { spentUsd: 20, limitUsd: 25 };
		expect(keys(s)).toEqual(['llm-spend-high']);
		s.llm = { spentUsd: 25, limitUsd: 25 };
		expect(keys(s)).toEqual(['llm-spend-limit']);
	});

	it('stays quiet about spend when the limit is off', () => {
		const s = quiet();
		s.llm = { spentUsd: 500, limitUsd: 0 };
		expect(keys(s)).toEqual([]);
	});

	it('fires once per provider that refused over billing', () => {
		const s = quiet();
		s.providerRefusals = [
			{ provider: 'gemini', message: 'monthly spending cap', at: 0 },
			{ provider: 'groq', message: '400 blocked_api_access', at: 0 }
		];
		const alerts = evaluateSignals(s, t);
		expect(alerts.map((a) => a.key)).toEqual([
			'llm-provider-refused:gemini',
			'llm-provider-refused:groq'
		]);
		expect(alerts[1].detail).toContain('blocked_api_access');
	});
});

describe('Watchdog', () => {
	const alert = (key: string): FiringAlert => ({ key, summary: `${key} summary`, detail: 'd' });

	it('announces once, reminds after REMIND_MS, and reports the clear', async () => {
		const notify = vi.fn().mockResolvedValue(undefined);
		const dog = new Watchdog(notify);

		await dog.apply([alert('stuck-runs')], 0);
		await dog.apply([alert('stuck-runs')], 5 * 60_000);
		expect(notify).toHaveBeenCalledTimes(1);
		expect(notify.mock.calls[0][0].subject).toBe('stuck-runs summary');

		await dog.apply([alert('stuck-runs')], REMIND_MS);
		expect(notify).toHaveBeenCalledTimes(2);
		expect(notify.mock.calls[1][0].subject).toBe('Still: stuck-runs summary');

		await dog.apply([], REMIND_MS + 1);
		expect(notify).toHaveBeenCalledTimes(3);
		expect(notify.mock.calls[2][0].subject).toBe('Cleared: stuck-runs summary');
		expect(dog.firing()).toEqual([]);
	});

	it('tracks each key on its own', async () => {
		const notify = vi.fn().mockResolvedValue(undefined);
		const dog = new Watchdog(notify);

		await dog.apply([alert('a')], 0);
		await dog.apply([alert('a'), alert('b')], 1);
		await dog.apply([alert('b')], 2);

		expect(notify.mock.calls.map((c) => c[0].subject)).toEqual([
			'a summary',
			'b summary',
			'Cleared: a summary'
		]);
		expect(dog.firing()).toEqual(['b']);
	});
});
