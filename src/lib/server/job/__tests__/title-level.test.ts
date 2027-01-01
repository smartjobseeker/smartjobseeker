import { describe, expect, it } from 'vitest';
import { otherLevelInTitle, otherLevelOnCard } from '../title-level';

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

	it.each([
		['Mid-level', 'Mid/Senior Backend Engineer'],
		['Mid-level', 'Mid to Senior Engineer'],
		['Mid-level', 'Middle/Senior Java Developer'],
		['Entry-level', 'Entry to Mid-Level Developer'],
		['Entry-level', 'Graduate / Mid-Level Engineer'],
		['Executive', 'Senior Vice President of Engineering'],
		['Entry-level', 'Senior Citizens Coordinator']
	])('keeps for %s a title that names it beside another: %s', (wanted, title) => {
		expect(otherLevelInTitle(title, [wanted])).toBeNull();
	});

	it('says nothing without a title or a wanted level', () => {
		expect(otherLevelInTitle(null, SENIOR)).toBeNull();
		expect(otherLevelInTitle('Junior Developer', [])).toBeNull();
	});
});

describe('otherLevelOnCard', () => {
	it('finds a level nobody asked for', () => {
		expect(otherLevelOnCard('Editor', ['Mid - Mid level'], SENIOR)).toBe('Mid level');
		expect(otherLevelOnCard('Editor', ['Senior level'], ['Entry-level'])).toBe('Senior level');
	});

	it.each([
		['a wanted level', 'Editor', ['Senior level']],
		['a wanted level beside another', 'Editor', ['Mid level', 'Senior level']],
		['a wanted level in the title', 'Senior Editor', ['Mid level']],
		['a level it does not know', 'Editor', ['Executive', 'Grade 5']],
		['no label', 'Editor', []]
	])('leaves a job with %s', (_what, title, labels) => {
		expect(otherLevelOnCard(title, labels, SENIOR)).toBeNull();
	});

	it('says nothing without a wanted level', () => {
		expect(otherLevelOnCard('Editor', ['Mid level'], [])).toBeNull();
	});
});
