import { describe, expect, it } from 'vitest';
import { closingDateOrNull } from '../closing-date';

const now = new Date('2027-03-10T12:00:00Z');

describe('closingDateOrNull', () => {
	it('keeps a full date', () => {
		expect(closingDateOrNull('2027-04-01', now)).toBe('2027-04-01');
		// A posting can be closed already; that is worth knowing too.
		expect(closingDateOrNull('2027-01-15', now)).toBe('2027-01-15');
	});

	it('gives a yearless date the next year it is still ahead in', () => {
		expect(closingDateOrNull('04-01', now)).toBe('2027-04-01');
		expect(closingDateOrNull('03-10', now)).toBe('2027-03-10');
		expect(closingDateOrNull('01-15', now)).toBe('2028-01-15');
		expect(closingDateOrNull('--04-01', now)).toBe('2027-04-01');
	});

	it('drops what is not a date, or too far off to be this posting', () => {
		expect(closingDateOrNull(null, now)).toBeNull();
		expect(closingDateOrNull('ASAP', now)).toBeNull();
		expect(closingDateOrNull('2027-02-30', now)).toBeNull();
		expect(closingDateOrNull('02-30', now)).toBeNull();
		expect(closingDateOrNull('2031-06-01', now)).toBeNull();
		expect(closingDateOrNull('1998-06-01', now)).toBeNull();
		expect(closingDateOrNull(20270401, now)).toBeNull();
	});

	it('finds the next 29 February only when it is next year', () => {
		expect(closingDateOrNull('02-29', new Date('2027-03-10T00:00:00Z'))).toBe('2028-02-29');
		expect(closingDateOrNull('02-29', new Date('2028-03-10T00:00:00Z'))).toBeNull();
	});
});
