import { describe, expect, it } from 'vitest';
import {
	capScore,
	eqfOfStudyType,
	judgeRequirements,
	languageCode,
	missYours,
	requirementCap,
	sameMisses,
	type JobRequirement,
	type Qualifications
} from './job-requirements';

const profile = (over: Partial<Qualifications> = {}): Qualifications => ({
	education: { level: 4, label: 'MBO level 4' },
	studying: null,
	hasEducation: true,
	languages: [
		{ code: 'nl', name: 'Dutch', level: 6, proficiency: 'native' },
		{ code: 'en', name: 'English', level: 5, proficiency: 'fluent' },
		{ code: null, name: 'Spanish', level: 3, proficiency: 'conversational' }
	],
	certificates: ['AWS Certified Cloud Practitioner'],
	...over
});

const degree = (over: Partial<JobRequirement> = {}): JobRequirement => ({
	kind: 'education',
	text: 'University degree in computer science, software engineering, or a related background',
	required: true,
	allows_equivalent: false,
	level: 6,
	language: null,
	field: 'computer science, software engineering',
	...over
});

const language = (code: string, level: number | null, required = true): JobRequirement => ({
	kind: 'language',
	text: `${code} at ${level}`,
	required,
	allows_equivalent: false,
	level,
	language: code,
	field: null
});

describe('eqfOfStudyType', () => {
	it.each([
		['Dutch Vocational Education (MBO level 4)', 4],
		['MBO niveau 3', 3],
		['Dutch Vocational Education (MBO)', 4],
		['Dutch VMBO-t education', 2],
		['Dutch primary education', 1],
		['Bachelor of Science', 6],
		["Bachelor's degree", 6],
		['HBO', 6],
		["Master's", 7],
		['MSc', 7],
		['PhD', 8],
		['Associate degree', 5],
		['VWO', 4],
		['Minor', null],
		['', null]
	])('%s is EQF %s', (text, level) => {
		expect(eqfOfStudyType(text)).toBe(level);
	});

	it('reads the field when the qualification is empty', () => {
		expect(eqfOfStudyType(null, 'Bachelor Informatica')).toBe(6);
	});
});

describe('languageCode', () => {
	it.each([
		['nl', 'nl'],
		['Dutch', 'nl'],
		['Nederlands', 'nl'],
		['English (UK)', 'en'],
		['en-GB', 'en'],
		['Deutsch', 'de'],
		['Polish', 'pl'],
		// As a CV in another language says it.
		['Engels', 'en'],
		['Duits', 'de'],
		['Anglais', 'en'],
		['Klingon', null],
		[null, null]
	])('%s is %s', (input, code) => {
		expect(languageCode(input)).toBe(code);
	});
});

describe('judgeRequirements: education', () => {
	it('a required degree with no way round it is a hard miss', () => {
		const [miss] = judgeRequirements([degree()], profile());
		expect(miss).toMatchObject({ kind: 'education', severity: 'hard', has: 'MBO level 4 (EQF 4)' });
	});

	it('an equivalent accepted makes it soft', () => {
		const [miss] = judgeRequirements([degree({ allows_equivalent: true })], profile());
		expect(miss.severity).toBe('soft');
	});

	it('a degree as a plus is soft', () => {
		const [miss] = judgeRequirements([degree({ required: false })], profile());
		expect(miss.severity).toBe('soft');
	});

	it('meeting the level is no miss', () => {
		expect(
			judgeRequirements([degree()], profile({ education: { level: 6, label: 'BSc' } }))
		).toEqual([]);
	});

	it('a degree under way turns a hard miss soft', () => {
		const [miss] = judgeRequirements([degree()], profile({ studying: { level: 6, label: 'HBO' } }));
		expect(miss.severity).toBe('soft');
	});

	it('no level on the profile is a check, never a cap', () => {
		const [miss] = judgeRequirements([degree()], profile({ education: null }));
		expect(miss).toMatchObject({ severity: 'check', has: 'no level set' });
		const [none] = judgeRequirements([degree()], profile({ education: null, hasEducation: false }));
		expect(none.has).toBe('none listed');
	});

	it('a requirement with no level is not judged', () => {
		expect(judgeRequirements([degree({ level: null })], profile())).toEqual([]);
	});
});

describe('judgeRequirements: language', () => {
	it('a required language the profile lacks is hard', () => {
		const [miss] = judgeRequirements([language('pl', 5)], profile());
		expect(miss).toMatchObject({ kind: 'language', severity: 'hard', has: 'none' });
	});

	it('a preferred one is soft', () => {
		expect(judgeRequirements([language('pl', 5, false)], profile())[0].severity).toBe('soft');
	});

	it('a level below the ask is a miss, matched by name when there is no code', () => {
		const [miss] = judgeRequirements([language('es', 5)], profile());
		expect(miss).toMatchObject({ severity: 'hard', has: 'conversational' });
	});

	it('meeting the level is no miss', () => {
		expect(judgeRequirements([language('nl', 6), language('en', 5)], profile())).toEqual([]);
	});

	it('a bare mention asks only that the profile lists the language', () => {
		expect(judgeRequirements([language('es', null)], profile())).toEqual([]);
		expect(judgeRequirements([language('de', null)], profile())[0].severity).toBe('hard');
	});
});

describe('judgeRequirements: the rest', () => {
	const req = (kind: JobRequirement['kind'], text: string, field: string | null = null) => ({
		kind,
		text,
		required: true,
		allows_equivalent: false,
		level: null,
		language: null,
		field
	});

	it('a certificate on the profile is no miss; one missing is soft', () => {
		expect(judgeRequirements([req('certificate', 'AWS certification', 'AWS')], profile())).toEqual(
			[]
		);
		const [miss] = judgeRequirements([req('certificate', 'PRINCE2', 'PRINCE2')], profile());
		expect(miss.severity).toBe('soft');
	});

	it('permits, licences and clearances are checks', () => {
		const misses = judgeRequirements(
			[req('permit', 'EU work permit'), req('licence', 'rijbewijs B'), req('clearance', 'VOG')],
			profile()
		);
		expect(misses.map((m) => m.severity)).toEqual(['check', 'check', 'check']);
	});

	it('orders hard misses first', () => {
		const misses = judgeRequirements(
			[req('permit', 'EU work permit'), degree({ required: false }), language('pl', 5)],
			profile()
		);
		expect(misses.map((m) => m.severity)).toEqual(['hard', 'soft', 'check']);
	});
});

describe('the cap', () => {
	it('caps per kind, lowest wins, hard only', () => {
		const misses = judgeRequirements([degree(), language('pl', 5)], profile());
		expect(requirementCap(misses)).toBe(59);
		expect(requirementCap(judgeRequirements([degree()], profile()))).toBe(74);
		expect(requirementCap(judgeRequirements([degree({ required: false })], profile()))).toBeNull();
		expect(capScore(100, misses)).toBe(59);
		expect(capScore(40, misses)).toBe(40);
		expect(capScore(90, [])).toBe(90);
		expect(capScore(90, null)).toBe(90);
	});

	it('a kind with no cap costs nothing', () => {
		expect(capScore(90, [{ kind: 'permit', text: 'x', severity: 'hard' }])).toBe(90);
	});
});

describe('missYours and sameMisses', () => {
	it('words what the profile shows', () => {
		const [edu] = judgeRequirements([degree()], profile());
		expect(missYours(edu)).toBe('Your highest: MBO level 4 (EQF 4).');
		const [lang] = judgeRequirements([language('pl', 5)], profile());
		expect(missYours(lang)).toBe('Not among your languages.');
	});

	it('compares by content', () => {
		const a = judgeRequirements([degree()], profile());
		expect(sameMisses(a, judgeRequirements([degree()], profile()))).toBe(true);
		expect(sameMisses(a, [])).toBe(false);
		expect(sameMisses(null, [])).toBe(true);
	});
});
