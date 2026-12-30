import { describe, expect, it } from 'vitest';
import {
	buildToggles,
	CONTACT_FIELDS,
	otherContactFields,
	printedOtherProfiles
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

	it('are the ones a version offers to hide, saying so when only one document has it', () => {
		expect(otherContactFields([gitlab, npm, blog])).toEqual([
			{ key: 'other:g1', label: 'GitLab' },
			{ key: 'other:b1', label: 'Blog (CV only)' }
		]);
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
