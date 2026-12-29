import { describe, expect, it } from 'vitest';
import {
	asOtherProfiles,
	formatOtherProfiles,
	importedOtherProfiles,
	MAX_OTHER_PROFILES,
	parseOtherProfiles,
	profileHost,
	profileUrl,
	suggestedProfileName
} from './other-profiles';

describe('profileUrl', () => {
	it('takes a web address, and puts https:// before a bare one', () => {
		expect(profileUrl(' https://gitlab.com/alex ')).toBe('https://gitlab.com/alex');
		expect(profileUrl('gitlab.com/alex')).toBe('https://gitlab.com/alex');
		expect(profileUrl('https://social.example/@alex')).toBe('https://social.example/@alex');
	});

	it.each([
		'',
		'alex',
		'https://',
		'https://gitlab',
		'git lab.com',
		'javascript:alert(1)',
		'data:text/html,x',
		'mailto:alex@example.com',
		'ftp://example.com/alex',
		null
	])('refuses %s', (value) => {
		expect(profileUrl(value)).toBeNull();
	});
});

it('reads the host without www.', () => {
	expect(profileHost('https://www.Example.com/alex')).toBe('example.com');
	expect(profileHost('nope')).toBeNull();
});

it.each([
	['https://gitlab.com/alex', 'Gitlab'],
	['https://alex.substack.com', 'Substack'],
	['https://www.example.co.uk/alex', 'Example'],
	['https://dev.to/alex', 'Dev'],
	['nope', '']
])('suggests a name for %s', (url, name) => {
	expect(suggestedProfileName(url)).toBe(name);
});

describe('asOtherProfiles', () => {
	it('keeps what is usable of anything it is given', () => {
		expect(asOtherProfiles(null)).toEqual([]);
		expect(asOtherProfiles('x')).toEqual([]);
		expect(
			asOtherProfiles([
				null,
				{ name: 'Bad', url: 'javascript:alert(1)' },
				{ url: 'https://gitlab.com/alex' },
				{ name: ' Blog ', url: 'blog.example.com' }
			])
		).toEqual([
			{ name: 'Gitlab', url: 'https://gitlab.com/alex' },
			{ name: 'Blog', url: 'https://blog.example.com' }
		]);
	});

	it('stops at the limit the API has', () => {
		const many = Array.from({ length: 30 }, (_, i) => ({ url: `https://example.com/${i}` }));
		expect(asOtherProfiles(many)).toHaveLength(MAX_OTHER_PROFILES);
	});
});

describe('importedOtherProfiles', () => {
	it('reads the fields of an export from before the list', () => {
		expect(
			importedOtherProfiles({
				stackoverflow_profile: 'https://stackoverflow.com/users/1/alex',
				npm_profile: 'alex',
				pypi_profile: ''
			})
		).toEqual([
			{ name: 'Stack Overflow', url: 'https://stackoverflow.com/users/1/alex' },
			{ name: 'npm', url: 'https://www.npmjs.com/~alex' }
		]);
	});

	it('reads the list of a newer one', () => {
		const other_profiles = [{ name: 'GitLab', url: 'https://gitlab.com/alex' }];
		expect(importedOtherProfiles({ other_profiles })).toEqual(other_profiles);
	});
});

it('comes back the same from the text a review shows', () => {
	const list = [
		{ name: 'Work: code', url: 'https://gitlab.com/alex' },
		{ name: 'npm', url: 'https://www.npmjs.com/~alex' }
	];
	expect(parseOtherProfiles(formatOtherProfiles(list))).toEqual(list);
	expect(formatOtherProfiles([])).toBeUndefined();
	expect(parseOtherProfiles(undefined)).toEqual([]);
});
