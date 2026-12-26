import { expect, it } from 'vitest';
import { SCHEDULE_DAYS, scheduleWords } from './schedule-words.ts';

it('says how often and when', () => {
	expect(SCHEDULE_DAYS.map((days) => scheduleWords(days * 24, 9, false))).toEqual([
		'every day around 9:00 AM',
		'every 2 days around 9:00 AM',
		'every 3 days around 9:00 AM',
		'every 5 days around 9:00 AM',
		'every week around 9:00 AM',
		'every 2 weeks around 9:00 AM'
	]);
	expect(scheduleWords(24, 0, true)).toBe('every day at 12:00 AM');
	expect(scheduleWords(24, 12, true)).toBe('every day at 12:00 PM');
	expect(scheduleWords(24, 21, true)).toBe('every day at 9:00 PM');
});
