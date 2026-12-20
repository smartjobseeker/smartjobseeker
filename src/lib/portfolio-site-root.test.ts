import { describe, expect, it } from 'vitest';
import { parseSiteRootMeta, rerouteTo, siteRootFor } from './portfolio-site-root';

describe('siteRootFor', () => {
	it('names the host and the portfolio route of a site at its domain root', () => {
		expect(siteRootFor('https://alexmorgan.dev/', 'alex-morgan')).toEqual({
			host: 'alexmorgan.dev',
			root: '/p/alex-morgan/portfolio'
		});
	});

	it('treats www as the apex', () => {
		expect(siteRootFor('https://www.alexmorgan.dev', 'alex-morgan')?.host).toBe('alexmorgan.dev');
	});

	it('gives nothing without a usable site address', () => {
		expect(siteRootFor(undefined, 'alex-morgan')).toBeNull();
		expect(siteRootFor('not a url', 'alex-morgan')).toBeNull();
		expect(siteRootFor('ftp://alexmorgan.dev/', 'alex-morgan')).toBeNull();
		expect(siteRootFor('https://alexmorgan.dev/', '')).toBeNull();
	});

	it('gives nothing for a site under a path, whose domain root is not the portfolio', () => {
		expect(siteRootFor('https://example.com/alex/', 'alex-morgan')).toBeNull();
	});
});

describe('rerouteTo', () => {
	const site = { host: 'alexmorgan.dev', root: '/p/alex-morgan/portfolio' };

	it('sends / on the owner’s domain, apex or www, to the portfolio', () => {
		expect(rerouteTo(new URL('https://alexmorgan.dev/'), site)).toBe('/p/alex-morgan/portfolio');
		expect(rerouteTo(new URL('https://www.alexmorgan.dev/'), site)).toBe(
			'/p/alex-morgan/portfolio'
		);
	});

	it('leaves the app’s own address and every other path alone', () => {
		expect(rerouteTo(new URL('https://app.example.com/'), site)).toBeUndefined();
		expect(rerouteTo(new URL('https://alexmorgan.dev/privacy'), site)).toBeUndefined();
		expect(rerouteTo(new URL('https://alexmorgan.dev/'), null)).toBeUndefined();
	});
});

describe('parseSiteRootMeta', () => {
	it('reads what SiteRootMeta writes', () => {
		expect(parseSiteRootMeta('/p/alex-morgan/portfolio alexmorgan.dev')).toEqual({
			host: 'alexmorgan.dev',
			root: '/p/alex-morgan/portfolio'
		});
	});

	it('refuses anything else', () => {
		expect(parseSiteRootMeta(null)).toBeNull();
		expect(parseSiteRootMeta('')).toBeNull();
		expect(parseSiteRootMeta('/p/alex-morgan/portfolio')).toBeNull();
		expect(parseSiteRootMeta('/login alexmorgan.dev')).toBeNull();
	});
});
