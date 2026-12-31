import { describe, expect, it } from 'vitest';
import { firstSearch, type FirstSearchInput } from './first-search.ts';

const AMSTERDAM = { name: 'Amsterdam' } as unknown as FirstSearchInput['places'][number];
const BERLIN = { name: 'Berlin' } as unknown as FirstSearchInput['places'][number];

const search = (over: Partial<FirstSearchInput> = {}) =>
	firstSearch({
		isFeed: false,
		searchable: true,
		siteInUse: false,
		earlierKeywords: [],
		profileTitle: null,
		newSite: false,
		skills: [],
		workLocation: [],
		remoteOnly: false,
		places: [],
		...over
	});

describe('the keywords of a new task', () => {
	it('are those of the latest task that has any, before the profile title', () => {
		expect(
			search({ earlierKeywords: [null, ' ', 'react', 'python'], profileTitle: 'Developer' })
				.keywords
		).toBe('react');
	});

	it('are the first part of the title otherwise', () => {
		expect(search({ profileTitle: 'Backend Developer | Python' }).keywords).toBe(
			'Backend Developer'
		);
		expect(search({ profileTitle: 'Full-stack Engineer - Fintech' }).keywords).toBe(
			'Full-stack Engineer'
		);
		expect(search({ profileTitle: 'Designer / Illustrator' }).keywords).toBe('Designer');
	});

	it('keep a title whole that has a slash or a comma in it', () => {
		for (const title of ['UI/UX Designer', 'VP, Engineering'])
			expect(search({ profileTitle: title }).keywords).toBe(title);
	});

	it('are left to the user for a second task on a site, or with nothing to go on', () => {
		expect(search({ siteInUse: true, earlierKeywords: ['react'] }).keywords).toBeNull();
		expect(search().keywords).toBeNull();
	});
});

describe('the keywords for a site the user adds', () => {
	const skills = ['React', 'Go', 'Python', 'React Native', 'C'];
	const onNewSite = (term: string, over: Partial<FirstSearchInput> = {}) =>
		search({ newSite: true, skills, earlierKeywords: [term], ...over }).keywords;

	it('are the first skill in the usual ones', () => {
		expect(onNewSite('full-stack developer python React')).toBe('Python');
		expect(onNewSite('react native developer')).toBe('React Native');
	});

	it('are the usual ones when those name no skill, not even inside a word', () => {
		expect(onNewSite('Django developer, C#')).toBe('Django developer, C#');
		expect(onNewSite('project manager')).toBe('project manager');
	});

	it('take no short skill out of a longer word', () => {
		const skills = ['Go', 'Python'];
		expect(onNewSite('Go-to-Market Manager', { skills })).toBe('Go-to-Market Manager');
		expect(onNewSite('Python-Entwickler', { skills })).toBe('Python');
		expect(onNewSite('Go developer', { skills })).toBe('Go');
	});

	it('are the usual ones on a site we know', () => {
		expect(onNewSite('developer Python React', { newSite: false })).toBe('developer Python React');
	});
});

describe('where a new task looks', () => {
	it('filters on the work locations, but not when that is all of them', () => {
		expect(search({ workLocation: ['Remote', 'Hybrid'] }).filters).toEqual({
			work_location: ['remote', 'hybrid']
		});
		expect(search({ workLocation: ['Remote', 'Hybrid', 'On-site'] }).filters).toEqual({});
		expect(search({ workLocation: ['Hybrid'], remoteOnly: true }).filters).toEqual({
			work_location: ['remote']
		});
	});

	it('gives a site one place, and none when only remote jobs count', () => {
		const places = [AMSTERDAM, BERLIN];
		expect(search({ places }).places).toEqual([AMSTERDAM]);
		expect(search({ places, remoteOnly: true }).places).toBeNull();
	});

	it('gives a feed every place, and remote jobs from anywhere when those count', () => {
		const feed = search({
			isFeed: true,
			searchable: false,
			places: [AMSTERDAM, BERLIN],
			workLocation: ['Remote', 'Hybrid']
		});
		expect(feed.places).toEqual([AMSTERDAM, BERLIN]);
		expect(feed.remoteAnywhere).toBe(true);
	});
});

it('searches for nothing on a site without a search', () => {
	expect(
		search({ searchable: false, profileTitle: 'Developer', places: [AMSTERDAM], remoteOnly: true })
	).toEqual({ keywords: null, places: null, remoteAnywhere: false, filters: {} });
});
