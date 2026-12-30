import { describe, expect, it } from 'vitest';
import {
	asOtherProfiles,
	formatOtherProfiles,
	importedOtherProfiles,
	MAX_OTHER_PROFILES,
	mergeOtherProfiles,
	newProfileId,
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
		).toMatchObject([
			{ name: 'Gitlab', url: 'https://gitlab.com/alex' },
			{ name: 'Blog', url: 'https://blog.example.com' }
		]);
	});

	it('stops at the limit the API has', () => {
		const many = Array.from({ length: 30 }, (_, i) => ({ url: `https://example.com/${i}` }));
		expect(asOtherProfiles(many)).toHaveLength(MAX_OTHER_PROFILES);
	});
});

describe('the id an entry is known by', () => {
	const url = 'https://gitlab.com/alex';

	it('is the one it has, whatever happens to its name and address', () => {
		expect(asOtherProfiles([{ id: 'abc1', name: 'Code', url }])[0].id).toBe('abc1');
	});

	it('comes from the address when it has none, the same each time', () => {
		const [first] = asOtherProfiles([{ name: 'GitLab', url }]);
		expect(first.id).toMatch(/^[a-z0-9]{1,32}$/);
		expect(asOtherProfiles([{ name: 'Renamed', url: `${url}/` }])[0].id).toBe(first.id);
	});

	it('is never shared, and never something a token could be broken by', () => {
		const ids = (list: unknown) => asOtherProfiles(list).map((p) => p.id);
		expect(
			new Set(ids(['a', 'b', 'c'].map((x) => ({ id: 'same', url: `https://x.example/${x}` })))).size
		).toBe(3);
		expect(ids([{ id: 'hide:phone', url }])[0]).toMatch(/^[a-z0-9]+$/);
		expect(asOtherProfiles([{ id: newProfileId(), url }])[0].id).toMatch(/^n[a-z0-9]+$/);
	});

	it('stays apart when a merge brings one id for two addresses', () => {
		const merged = mergeOtherProfiles(
			asOtherProfiles([{ id: 'one', url }]),
			asOtherProfiles([{ id: 'one', url: 'https://codeberg.org/alex' }])
		);
		expect(merged.map((p) => p.id)).toEqual(['one', 'onex2']);
	});
});

it('prints on the documents that were asked for, and on none without a choice', () => {
	const documents = (value?: unknown) =>
		asOtherProfiles([{ url: 'https://gitlab.com/alex', documents: value }])[0].documents;
	expect([documents(), documents('cv'), documents(['letter'])]).toEqual([[], [], []]);
	expect(documents(['cv'])).toEqual(['cv']);
	expect(documents(['cv', 'resume', 'cv'])).toEqual(['resume', 'cv']);
	// How it was stored at first: one yes or no for both.
	expect([documents(false), documents(true)]).toEqual([[], ['resume', 'cv']]);
});

describe('importedOtherProfiles', () => {
	it('reads the fields of an export from before the list', () => {
		expect(
			importedOtherProfiles({
				stackoverflow_profile: 'https://stackoverflow.com/users/1/alex',
				npm_profile: 'alex',
				pypi_profile: ''
			})
		).toMatchObject([
			{ name: 'Stack Overflow', url: 'https://stackoverflow.com/users/1/alex' },
			{ name: 'npm', url: 'https://www.npmjs.com/~alex' }
		]);
	});

	it('puts one ~ before an npm name, typed with one or without', () => {
		expect(importedOtherProfiles({ npm_profile: '~alex' })).toMatchObject([
			{ name: 'npm', url: 'https://www.npmjs.com/~alex' }
		]);
	});

	it('reads the list of a newer one', () => {
		const other_profiles = [{ name: 'GitLab', url: 'https://gitlab.com/alex' }];
		expect(importedOtherProfiles({ other_profiles })).toMatchObject(other_profiles);
	});
});

it('comes back the same from the text a review shows', () => {
	const list = asOtherProfiles([
		{ name: 'Work: code', url: 'https://gitlab.com/alex', documents: ['cv'] },
		{ name: 'npm', url: 'https://www.npmjs.com/~alex', documents: ['cv'] }
	]);
	expect(parseOtherProfiles(formatOtherProfiles(list))).toEqual(list);
	expect(formatOtherProfiles([])).toBeUndefined();
	expect(parseOtherProfiles(undefined)).toEqual([]);
});
