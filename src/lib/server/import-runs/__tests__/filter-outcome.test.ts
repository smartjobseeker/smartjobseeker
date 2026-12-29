import { describe, expect, it, vi } from 'vitest';

vi.mock('#lib/server/db/index.ts', () => ({ dbDirect: {} }));

import { type FilterRun, summarizeMisses } from '../filter-outcome';

const REMOTE = 'work_location=remote';
const run = (
	missed: string[],
	applied: string[] = [],
	over: Partial<FilterRun> = {}
): FilterRun => ({
	platformId: 1,
	platformName: 'Acme Jobs',
	published: true,
	unsupported: {},
	outcome: { applied, missed },
	at: new Date(),
	...over
});

describe('summarizeMisses', () => {
	it('counts the misses, and how many of the latest came in a row', () => {
		const runs = [run([REMOTE]), run([REMOTE]), run([], [REMOTE]), run([REMOTE])];
		expect(summarizeMisses(runs)).toMatchObject([
			{ selection: REMOTE, runs: 4, missed: 3, inARow: 2 }
		]);
	});

	it('drops a filter that the latest run set again', () => {
		expect(summarizeMisses([run([], [REMOTE]), run([REMOTE]), run([REMOTE])])).toEqual([]);
	});

	it('does not count a run that never asked for the filter', () => {
		const runs = [run([REMOTE]), run([], ['time_posted=past_week']), run([REMOTE])];
		expect(summarizeMisses(runs)).toMatchObject([{ runs: 2, missed: 2, inARow: 2 }]);
	});

	it('leaves out what the site is listed as not offering', () => {
		const unsupported = { work_location: ['hybrid'] };
		const runs = [run([REMOTE, 'work_location=hybrid'], [], { unsupported })];
		expect(summarizeMisses(runs).map((m) => m.selection)).toEqual([REMOTE]);
	});

	it('keeps sites apart, the longest streak first', () => {
		const other = { platformId: 2, platformName: 'Beta Jobs' };
		const runs = [run([REMOTE]), run([REMOTE], [], other), run([REMOTE], [], other)];
		expect(summarizeMisses(runs).map((m) => [m.platformId, m.inARow])).toEqual([
			[2, 2],
			[1, 1]
		]);
	});
});
