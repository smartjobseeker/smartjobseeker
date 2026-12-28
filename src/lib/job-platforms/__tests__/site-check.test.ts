import { describe, expect, it } from 'vitest';
import { accessText, proposalOf, type SiteCheck, type SiteSettings } from '../site-check.ts';

const check = (over: Partial<SiteCheck> = {}): SiteCheck => ({
	page_url: 'https://board.example/jobs',
	access: 'open',
	signed_in: null,
	sign_in_url: null,
	keywords: true,
	location: true,
	filters: {},
	...over
});
const now = (over: Partial<SiteSettings> = {}): SiteSettings => ({
	sign_in_first: false,
	login_page_url: null,
	unsupported_filters: {},
	...over
});
const work = (values: Record<string, 'found' | 'missing' | 'unknown'>) => ({
	filters: { work_location: { values, called: {} } }
});

describe('proposalOf', () => {
	it('has nothing to propose when the site says what the row says', () => {
		expect(proposalOf(check(work({ remote: 'found' })), now())).toEqual({
			settings: null,
			changes: []
		});
	});

	it('adds what is missing and takes off what is there after all', () => {
		const proposal = proposalOf(
			check(work({ remote: 'found', hybrid: 'missing' })),
			now({ unsupported_filters: { work_location: ['remote'], sort_by: ['newest'] } })
		);
		expect(proposal.settings?.unsupported_filters).toEqual({
			work_location: ['hybrid'],
			sort_by: ['newest']
		});
		expect(proposal.changes).toHaveLength(2);
	});

	it('leaves a value it could not read as it was', () => {
		const row = now({ unsupported_filters: { work_location: ['hybrid'] } });
		expect(proposalOf(check(work({ hybrid: 'unknown', onsite: 'unknown' })), row).settings).toBe(
			null
		);
	});

	it('drops a filter from the list when none of its values is left on it', () => {
		const row = now({ unsupported_filters: { work_location: ['remote'] } });
		expect(proposalOf(check(work({ remote: 'found' })), row).settings?.unsupported_filters).toEqual(
			{}
		);
	});

	it('proposes signing in first, on the page that came or the one the row has', () => {
		const wall = check({ access: 'sign_in', sign_in_url: 'https://board.example/login' });
		expect(proposalOf(wall, now()).settings).toMatchObject({
			sign_in_first: true,
			login_page_url: 'https://board.example/login'
		});
		expect(
			proposalOf(wall, now({ login_page_url: 'https://id.board.example/' })).settings
		).toMatchObject({ login_page_url: 'https://id.board.example/' });
	});

	it('proposes no sign-in without a page to do it on', () => {
		expect(proposalOf(check({ access: 'sign_in' }), now()).settings).toBeNull();
	});

	it('never turns signing in first off because a page opened', () => {
		expect(proposalOf(check(), now({ sign_in_first: true })).settings).toBeNull();
	});
});

describe('accessText', () => {
	it('does not call a page open to anyone when the browser was signed in', () => {
		expect(accessText(check({ signed_in: true }))).toContain('not checked');
		expect(accessText(check())).toBe('Opens without signing in');
	});
});
