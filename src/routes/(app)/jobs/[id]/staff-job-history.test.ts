import { describe, expect, it } from 'vitest';
import { jobHistory } from './staff-job-history';

const at = (day: number) => new Date(`2026-12-${String(day).padStart(2, '0')}T09:00:00Z`);
const score = (value: number, day: number) => ({
	score: value,
	skill_match_percentage: 70,
	skip_reason: null,
	date_created: at(day)
});
const NOTHING = { importers: [], scrapeHistory: [], matchHistory: [], match: null };

describe('jobHistory', () => {
	it('puts imports and scores in one list, newest first', () => {
		const events = jobHistory({
			importers: [{ profileName: 'Alex', scrapedAt: at(1) }],
			scrapeHistory: [{ processed_at: at(5) }],
			matchHistory: [score(80, 6), score(60, 2)],
			match: score(80, 6)
		});
		expect(events.map((event) => [event.kind, event.at])).toEqual([
			['score', at(6)],
			['import', at(5)],
			['score', at(2)],
			['import', at(1)]
		]);
	});

	it("lists a profile's first import once, under its name", () => {
		// As text in one list and as a date in the other, it is the same moment.
		const events = jobHistory({
			...NOTHING,
			importers: [{ profileName: 'Alex', scrapedAt: at(1).toISOString() }],
			scrapeHistory: [{ processed_at: at(3) }, { processed_at: at(1) }]
		});
		expect(events).toEqual([
			{ kind: 'import', at: at(3), by: null },
			{ kind: 'import', at: at(1).toISOString(), by: 'Alex' }
		]);
	});

	it('takes the current match only for a job without a score log', () => {
		const match = score(80, 6);
		expect(jobHistory({ ...NOTHING, match })).toEqual([
			{ kind: 'score', at: at(6), score: 80, skills: 70, skipReason: null }
		]);
		expect(jobHistory({ ...NOTHING, matchHistory: [score(60, 2)], match })).toHaveLength(1);
		expect(jobHistory(NOTHING)).toEqual([]);
	});

	it('puts an import without a date last', () => {
		const events = jobHistory({
			...NOTHING,
			importers: [
				{ profileName: 'Sam', scrapedAt: null },
				{ profileName: 'Alex', scrapedAt: at(1) }
			]
		});
		expect(events.map((event) => event.kind === 'import' && event.by)).toEqual(['Alex', 'Sam']);
	});
});
