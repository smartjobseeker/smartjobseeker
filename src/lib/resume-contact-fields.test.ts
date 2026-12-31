import { describe, expect, it } from 'vitest';
import {
	buildToggles,
	chainToggles,
	CONTACT_FIELDS,
	otherContactFields,
	printedOtherProfiles,
	withContact
} from './resume-contact-fields';

const gitlab = {
	id: 'g1',
	name: 'GitLab',
	url: 'https://gitlab.com/alex',
	documents: ['resume', 'cv']
};
const blog = { id: 'b1', name: 'Blog', url: 'https://alex.example.com', documents: ['cv'] };
const npm = { id: 'n1', name: 'npm', url: 'https://www.npmjs.com/~alex', documents: [] };
const standard = CONTACT_FIELDS.map((f) => f.key);

describe('the profiles on other sites a document prints', () => {
	it('are the ones on that kind of document, which its version does not hide', () => {
		const all = [gitlab, npm, blog];
		expect(printedOtherProfiles(all, [], 'cv')).toEqual([gitlab, blog]);
		expect(printedOtherProfiles(all, [], 'resume')).toEqual([gitlab]);
		expect(printedOtherProfiles(all, [], undefined)).toEqual([gitlab]);
		expect(printedOtherProfiles(all, ['hide:other:g1'], 'cv')).toEqual([blog]);
		expect(printedOtherProfiles(null, [], 'cv')).toEqual([]);
	});

	it('are drawn on the page that edits it when hidden, but not when on the other document', () => {
		const drawn = printedOtherProfiles(
			[gitlab, npm, blog],
			['hide:other:g1'],
			'resume',
			() => true
		);
		expect(drawn).toEqual([gitlab]);
	});

	it('are the ones a version offers to hide, saying so when only one document has it', () => {
		expect(otherContactFields([gitlab, npm, blog])).toEqual([
			{ key: 'other:g1', label: 'GitLab' },
			{ key: 'other:b1', label: 'Blog (CV only)' }
		]);
	});
});

describe('chainToggles', () => {
	const general = ['hide:phone', 'nationality'];

	it('hides what a version it builds on hides', () => {
		expect(chainToggles([null, general])).toEqual(['nationality', 'hide:phone']);
	});

	it('lets the version nearest the document decide', () => {
		expect(chainToggles([['show:phone'], general])).toEqual(['nationality']);
		expect(chainToggles([['hide:phone'], ['show:phone'], general])).toContain('hide:phone');
	});

	it('keeps to the detail that was named, on another site too', () => {
		expect(chainToggles([['show:other:g1'], ['hide:other:g1', 'hide:email']])).toEqual([
			'hide:email'
		]);
	});
});

describe('withContact', () => {
	it('says only what the versions it builds on do not', () => {
		expect(withContact(null, 'phone', false, [])).toEqual(['hide:phone']);
		expect(withContact(['anonymous'], 'phone', true, ['hide:phone'])).toEqual([
			'anonymous',
			'show:phone'
		]);
		expect(withContact(['anonymous'], 'phone', false, ['hide:phone'])).toEqual(['anonymous']);
	});

	it('takes back what it said before', () => {
		expect(withContact(['hide:phone'], 'phone', true, [])).toEqual([]);
		expect(withContact(['show:phone'], 'phone', false, ['hide:phone'])).toEqual([]);
	});
});

describe('buildToggles', () => {
	const all = ['other:g1', 'other:n1'];

	it('hides what was left unchecked and keeps the other toggles', () => {
		expect(buildToggles(['email'], ['nationality', 'hide:email'])).toEqual([
			'nationality',
			...standard.filter((key) => key !== 'email').map((key) => `hide:${key}`)
		]);
	});

	it('hides an unchecked other profile and shows a checked one', () => {
		expect(buildToggles(standard, [], { offered: ['other:g1'], all })).toEqual(['hide:other:g1']);
		expect(
			buildToggles([...standard, 'other:g1'], ['hide:other:g1'], { offered: ['other:g1'], all })
		).toEqual([]);
	});

	it('no longer shows in spite of its base what is unchecked now', () => {
		const checked = standard.filter((key) => key !== 'phone');
		expect(buildToggles(checked, ['show:phone'])).toEqual(['hide:phone']);
		expect(buildToggles(standard, ['show:phone'])).toEqual(['show:phone']);
	});

	it('leaves one alone that had no checkbox, hidden or not', () => {
		expect(buildToggles(standard, ['hide:other:n1'], { offered: ['other:g1'], all })).toEqual([
			'hide:other:n1',
			'hide:other:g1'
		]);
		expect(buildToggles(standard, [], { offered: [], all })).toEqual([]);
	});

	it('drops the token of a profile that is gone, and offers nothing it does not have', () => {
		expect(buildToggles(standard, ['hide:other:gone'], { offered: ['other:gone'], all })).toEqual(
			[]
		);
	});
});
