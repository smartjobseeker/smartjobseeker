import { expect, test } from 'vitest';
import { formatTzLabel } from './timezone.ts';

test.each([
	['Asia/Tokyo', 'Tokyo (UTC+9)'],
	['Asia/Kolkata', 'Kolkata (UTC+5:30)'],
	['America/Bogota', 'Bogota (UTC-5)'],
	['UTC', 'UTC'],
	['Not/A_Zone', 'Not/A_Zone']
])('labels %s with its offset from UTC', (timezone, label) => {
	expect(formatTzLabel(timezone)).toBe(label);
});
