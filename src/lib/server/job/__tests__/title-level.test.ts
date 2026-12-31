import { describe, expect, it } from 'vitest';
import { otherLevelInTitle } from '../title-level';

const SENIOR = ['Senior', 'Lead'];

describe('otherLevelInTitle', () => {
	it.each([
		['Junior Developer', 'Junior'],
		['Software Engineer Intern', 'Intern'],
		['Developer (Jr.)', 'Jr'],
		['Mid-Level Engineer', 'Mid-Level'],
		['Werkstudent*in Marketing', 'Werkstudent'],
		['Working Student, Data', 'Working Student']
	])('finds the level of %s', (title, word) => {
		expect(otherLevelInTitle(title, SENIOR)).toBe(word);
	});

	it.each([
		'Developer',
		'Junior / Senior Developer',
		'Lead of the Junior Programme',
		'Internal Tools Engineer',
		'International Sales',
		'Lead Generation Specialist'
	])('leaves %s', (title) => {
		expect(otherLevelInTitle(title, SENIOR)).toBeNull();
	});

	it('knows a senior who is not a level', () => {
		expect(otherLevelInTitle('Senior Developer', ['Entry-level'])).toBe('Senior');
		expect(otherLevelInTitle('Senior Living Cook', ['Entry-level'])).toBeNull();
	});

	it('says nothing without a title or a wanted level', () => {
		expect(otherLevelInTitle(null, SENIOR)).toBeNull();
		expect(otherLevelInTitle('Junior Developer', [])).toBeNull();
	});
});
