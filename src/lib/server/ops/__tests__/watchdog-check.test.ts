/**
 * A full check of the watchdog, with its reads stubbed: one that fails must not
 * read as "nothing wrong", which sent a "Cleared" and the same alert again at
 * the next check.
 */
import { beforeEach, expect, it, vi } from 'vitest';

const { beat, misses, notRead, waiting } = vi.hoisted(() => ({
	beat: vi.fn(),
	misses: vi.fn(),
	notRead: vi.fn(),
	waiting: vi.fn()
}));

vi.mock('#lib/server/db/index.ts', () => ({ db: { execute: async () => ({ rows: [] }) } }));
vi.mock('#lib/server/llm/spend-limit.ts', () => ({ spentTodayUsd: async () => 0 }));
vi.mock('#lib/server/llm/provider-refusals.ts', () => ({ recentProviderRefusals: async () => [] }));
vi.mock('#lib/server/job/matcher-state.ts', () => ({ matcherLastBeatAgeMs: beat }));
vi.mock('#lib/server/import-runs/filter-outcome.ts', () => ({ readFilterMisses: misses }));
vi.mock('#lib/server/import-runs/unread-jobs.ts', () => ({ readSitesNotRead: notRead }));

const queue = { getJobCountByTypes: async () => 0, getJobs: async () => [] };
vi.mock('#lib/server/queue/scraper-queue.ts', () => ({
	getDesktopQueue: () => ({ ...queue, getJobCountByTypes: waiting }),
	getFeedQueue: () => queue
}));
vi.mock('#lib/server/queue/ats-board-queue.ts', () => ({ getAtsBoardQueue: () => queue }));
vi.mock('#lib/server/queue/corpus-match-queue.ts', () => ({ getCorpusMatchQueue: () => queue }));
vi.mock('#lib/server/queue/rescrape-queue.ts', () => ({ getRescrapeQueue: () => queue }));
vi.mock('#lib/server/queue/search-form-probe-queue.ts', () => ({
	getSearchFormProbeQueue: () => queue
}));
vi.mock('#lib/server/queue/match-queue.ts', () => ({ getMatchQueue: () => queue }));

import { Watchdog } from '../watchdog';

const miss = {
	platformId: 9,
	platformName: 'Acme Jobs',
	published: true,
	selection: 'remote',
	inARow: 5
};

beforeEach(() => {
	vi.spyOn(console, 'warn').mockImplementation(() => undefined);
	beat.mockReset().mockResolvedValue(0);
	misses.mockReset().mockResolvedValue([]);
	notRead.mockReset().mockResolvedValue([]);
	waiting.mockReset().mockResolvedValue(0);
});

it.each([
	['the missed filters', misses, [miss], [], 'filters-missed:9'],
	[
		'the sites that are not read',
		notRead,
		[{ platformId: 9, platformName: 'Acme Jobs', inARow: 2 }],
		[],
		'jobs-unread:9'
	],
	['the matcher heartbeat', beat, 60 * 60_000, 0, 'matcher-silent'],
	['a queue', waiting, 500, 0, 'queue-depth:scraper-desktop']
])('keeps an alert over a failed read of %s', async (_name, read, wrong, fine, key) => {
	const notify = vi.fn().mockResolvedValue(undefined);
	const dog = new Watchdog(notify);

	read.mockResolvedValue(wrong);
	await dog.check();
	expect(dog.firing()).toEqual([key]);

	// Twice, so the value kept is not lost at the second failure.
	read.mockRejectedValue(new Error('connection reset'));
	await dog.check();
	await dog.check();
	expect(dog.firing()).toEqual([key]);
	expect(notify).toHaveBeenCalledTimes(1);

	read.mockResolvedValue(fine);
	await dog.check();
	expect(dog.firing()).toEqual([]);
	expect(notify.mock.calls[1][0].subject).toMatch(/^Cleared: /);
});

it('raises nothing over a read that never worked', async () => {
	misses.mockRejectedValue(new Error('connection reset'));
	const notify = vi.fn();
	await new Watchdog(notify).check();
	expect(notify).not.toHaveBeenCalled();
});
