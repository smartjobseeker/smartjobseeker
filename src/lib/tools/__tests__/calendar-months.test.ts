import { expect, it } from 'vitest';
import { addCalendarMonths } from '../calendar-months';

const plus = (from: string, months: number) =>
	addCalendarMonths(new Date(from), months).toISOString();

it('keeps the day and the time of day', () => {
	expect(plus('2027-01-15T10:30:00Z', 1)).toBe('2027-02-15T10:30:00.000Z');
	expect(plus('2027-11-15T10:30:00Z', 3)).toBe('2028-02-15T10:30:00.000Z');
	expect(plus('2027-03-15T10:30:00Z', 0)).toBe('2027-03-15T10:30:00.000Z');
});

it('takes the last day of a month that is shorter', () => {
	expect(plus('2027-01-31T00:00:00Z', 1)).toBe('2027-02-28T00:00:00.000Z');
	expect(plus('2028-01-31T00:00:00Z', 1)).toBe('2028-02-29T00:00:00.000Z');
	expect(plus('2027-01-31T00:00:00Z', 2)).toBe('2027-03-31T00:00:00.000Z');
});
