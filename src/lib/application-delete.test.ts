import { describe, expect, it } from 'vitest';
import { deleteApplicationMessage, holdsNothing } from './application-delete.ts';

describe('holdsNothing', () => {
	it('is true for one just started', () => {
		expect(
			holdsNothing({
				application_letters: [],
				application_questions: [],
				application_records: [],
				file: null
			})
		).toBe(true);
	});

	it('is false once anything is on it', () => {
		expect(holdsNothing({ application_letters: [{}] })).toBe(false);
		expect(holdsNothing({ application_questions: [{}] })).toBe(false);
		expect(holdsNothing({ application_records: [{}] })).toBe(false);
		expect(holdsNothing({ file: { id: 'f' } })).toBe(false);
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
