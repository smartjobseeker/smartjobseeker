import { describe, expect, it } from 'vitest';
import { formatSalaryRange } from './format';

describe('formatSalaryRange', () => {
	it('says what the amount is per', () => {
		expect(formatSalaryRange(4000, 5000, 'EUR', 'monthly')).toBe('€4,000 – €5,000 / month');
	});

	it('calls a fixed price that, and not a rate', () => {
		expect(formatSalaryRange(6000, 6000, 'EUR', 'project')).toBe('€6,000 fixed price');
	});

	it('leaves out a period it does not know', () => {
		expect(formatSalaryRange(4000, null, 'EUR', 'sprint')).toBe('From €4,000');
	});
});
