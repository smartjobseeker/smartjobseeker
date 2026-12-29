import { describe, expect, it } from 'vitest';
import { filterLabel, missedFiltersNote } from './filter-outcome';

describe('missedFiltersNote', () => {
	it('is silent when every filter was set, or none was recorded', () => {
		expect(missedFiltersNote(null)).toBeNull();
		expect(missedFiltersNote({ applied: ['work_location=remote'], missed: [] })).toBeNull();
	});

	it('says matching covers a filter that is checked again later', () => {
		const note = missedFiltersNote({ applied: [], missed: ['work_location=remote'] });
		expect(note).toContain(filterLabel('work_location=remote'));
		expect(note).toContain('Matching leaves out');
	});

	it('does not promise that for a filter nothing checks later', () => {
		const note = missedFiltersNote({
			applied: [],
			missed: ['work_location=remote', 'time_posted=past_week']
		});
		expect(note).not.toContain('Matching leaves out');
	});
});

describe('filterLabel', () => {
	it('words a filter as the task form does, and leaves an unknown one as it is', () => {
		expect(filterLabel('work_location=remote')).toMatch(/: Remote$/);
		expect(filterLabel('colour=blue')).toBe('colour=blue');
	});
});
