import { describe, expect, it } from 'vitest';
import { jobClosing } from '../job-closing';

const now = new Date('2027-03-10T15:30:00Z');

describe('jobClosing', () => {
	it('says nothing without a date', () => {
		expect(jobClosing(null, now)).toBeNull();
		expect(jobClosing('', now)).toBeNull();
		expect(jobClosing('14 March', now)).toBeNull();
	});

	it('counts calendar days, so today is today all day', () => {
		expect(jobClosing('2027-03-10', now)).toMatchObject({ text: 'Closes today', tone: 'soon' });
		expect(jobClosing('2027-03-11', now)).toMatchObject({ text: 'Closes tomorrow', tone: 'soon' });
		expect(jobClosing('2027-03-17', now)).toMatchObject({ text: 'Closes in 7 days', tone: 'soon' });
	});

	it('gives the date when it is further off', () => {
		expect(jobClosing('2027-03-18', now)).toMatchObject({ text: 'Closes Mar 18', tone: 'open' });
	});

	it('says closed once it has passed', () => {
		expect(jobClosing('2027-03-09', now)).toMatchObject({
			text: 'Closed Mar 9',
			tone: 'closed',
			days: -1
		});
	});
});
