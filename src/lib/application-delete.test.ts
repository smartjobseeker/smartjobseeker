import { describe, expect, it } from 'vitest';
import { deleteApplicationMessage, holdsNothing } from './application-delete.ts';

describe('holdsNothing', () => {
	it('is true for one just started', () => {
		expect(
			holdsNothing({
				application_letters: [],
				application_questions: [],
				application_records: [],
				application_status_logs: [{}],
				interview_rounds: [],
				file: null,
				cv_type_sent: null,
				salary_expectation: null,
				offer_terms: null,
				people: []
			})
		).toBe(true);
	});

	it('is false once anything is on it', () => {
		expect(holdsNothing({ application_letters: [{}] })).toBe(false);
		expect(holdsNothing({ application_questions: [{}] })).toBe(false);
		expect(holdsNothing({ application_records: [{}] })).toBe(false);
		expect(holdsNothing({ file: { id: 'f' } })).toBe(false);
		expect(holdsNothing({ people: [{}] })).toBe(false);
		expect(holdsNothing({ interview_rounds: [{}] })).toBe(false);
		expect(holdsNothing({ cv_type_sent: 'pdf' })).toBe(false);
		expect(holdsNothing({ salary_expectation: '60000.00' })).toBe(false);
		expect(holdsNothing({ offer_terms: { base: 60000 } })).toBe(false);
	});

	it('counts a status change past the first, not the one it started with', () => {
		expect(holdsNothing({ application_status_logs: [{}] })).toBe(true);
		expect(holdsNothing({ application_status_logs: [{}, {}] })).toBe(false);
	});
});

describe('deleteApplicationMessage', () => {
	it('reassures when nothing would be lost', () => {
		expect(deleteApplicationMessage({})).toBe('Nothing has been added to it yet.');
	});

	it('says what goes when something would', () => {
		expect(deleteApplicationMessage({ application_records: [{}] })).toMatch(/can't be undone/);
	});
});
