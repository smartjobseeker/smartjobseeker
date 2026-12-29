import { describe, expect, it } from 'vitest';
import type { SiteCheck } from '../job-platforms/site-check';
import { missingFilterNotes, setupFindings } from './site-setup';

const check = (over: Partial<SiteCheck> = {}): SiteCheck => ({
	page_url: 'https://board.example.com/jobs',
	access: 'open',
	signed_in: false,
	sign_in_url: null,
	keywords: true,
	location: true,
	filters: {
		time_posted: { values: { '24h': 'found', week: 'found', month: 'found' }, called: {} },
		work_location: {
			values: { remote: 'found', hybrid: 'missing', onsite: 'missing' },
			called: {}
		},
		sort_by: { values: { newest: 'unknown' }, called: {} }
	},
	...over
});

describe('setupFindings', () => {
	it('names a filter whole when all of it is there, and by its choices when not', () => {
		const said = setupFindings(check()).join('\n');
		expect(said).toContain('without signing in');
		expect(said).toContain('Filters it has: Posted and Work location (Remote).');
		expect(said).toContain('Not there: Work location (Hybrid, On-site).');
		expect(said).toContain("We couldn't tell: Sort by.");
	});

	it('does not claim a site is open when the browser was signed in', () => {
		expect(setupFindings(check({ signed_in: true }))[0]).not.toContain('without signing in');
	});

	it.each(['sign_in', 'human_check'] as const)('says only what stood in the way: %s', (access) => {
		expect(setupFindings(check({ access, filters: {} }))).toHaveLength(1);
	});

	it('doubts a page without a search box', () => {
		expect(setupFindings(check({ keywords: false })).join()).toContain('no box for search words');
	});
});

describe('missingFilterNotes', () => {
	const unsupported = { work_location: ['hybrid'], time_posted: ['24h'] };

	it('says what happens to a choice the site has no filter for', () => {
		const notes = missingFilterNotes(
			{ work_location: ['remote', 'hybrid'], time_posted: '24h' },
			unsupported,
			'Example Board'
		);
		expect(notes).toHaveLength(2);
		expect(notes.find((n) => n.includes('Hybrid'))).toContain('matching sorts them out');
		expect(notes.find((n) => n.includes('24 hours'))).toContain('leaves it out');
	});

	it('says nothing about choices that are there, or that were not made', () => {
		expect(missingFilterNotes({ work_location: ['remote'] }, unsupported, 'Example')).toEqual([]);
		expect(missingFilterNotes({ work_location: ['hybrid'] }, null, 'Example')).toEqual([]);
	});
});
