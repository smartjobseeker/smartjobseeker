import { existsSync } from 'node:fs';
import { resolve } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { guideDescription, guideSections } from '#lib/guide/index.ts';
import { robotsTxt, sitemapXml } from '#lib/server/site/robots.ts';
import { SITE_LEGAL, SITE_NAV, sitemapPaths } from '#lib/site/pages.ts';

const getEnv = vi.hoisted(() => vi.fn());
vi.mock('#lib/tools/get-env.ts', () => ({ getEnv }));

const { siteIndexingOn, siteOrigin } = await import('#lib/server/site/indexing.ts');

const SITE_ROUTES = resolve(import.meta.dirname, '../../../../routes/(site)');

/** Stand in for the env, honouring the caller's default like the real one. */
function envIs(values: Record<string, string>) {
	getEnv.mockImplementation((key: string, fallback: string) => values[key] ?? fallback);
}

afterEach(() => getEnv.mockReset());

describe('site indexing flag', () => {
	it('is off unless the deployment turns it on', () => {
		envIs({});
		expect(siteIndexingOn()).toBe(false);
		envIs({ SJS_SITE_INDEXING: 'maybe' });
		expect(siteIndexingOn()).toBe(false);
		envIs({ SJS_SITE_INDEXING: 'true' });
		expect(siteIndexingOn()).toBe(true);
	});

	it('gives the origin without a trailing slash', () => {
		envIs({ SJS_APP_URL_HOST: 'https://jobs.example.com/' });
		expect(siteOrigin()).toBe('https://jobs.example.com');
		envIs({});
		expect(siteOrigin()).toBe('');
	});
});

describe('robots.txt', () => {
	it('never shuts crawlers out of the pages, so a noindex can be read', () => {
		for (const indexing of [true, false]) {
			const text = robotsTxt({ indexing, origin: 'https://jobs.example.com' });
			expect(text).not.toMatch(/^Disallow: \/$/m);
			expect(text).toContain('Disallow: /api/');
		}
	});

	it('names the sitemap only where there is one', () => {
		expect(robotsTxt({ indexing: true, origin: 'https://jobs.example.com' })).toContain(
			'Sitemap: https://jobs.example.com/sitemap.xml'
		);
		expect(robotsTxt({ indexing: false, origin: 'https://jobs.example.com' })).not.toContain(
			'Sitemap'
		);
		expect(robotsTxt({ indexing: true, origin: '' })).not.toContain('Sitemap');
	});
});

describe('sitemap', () => {
	it('lists the front page, every header and footer page, and every guide section', () => {
		const paths = sitemapPaths();
		expect(paths[0]).toBe('/');
		for (const link of [...SITE_NAV, ...SITE_LEGAL]) {
			// `/guide` only redirects, so its sections stand in for it.
			if (link.path === 'guide') continue;
			expect(paths).toContain(`/${link.path}`);
		}
		for (const section of guideSections) {
			expect(paths).toContain(`/guide/${section.slug}`);
		}
		expect(new Set(paths).size).toBe(paths.length);
	});

	it('lists only pages that exist', () => {
		for (const link of [...SITE_NAV, ...SITE_LEGAL]) {
			expect(existsSync(resolve(SITE_ROUTES, link.path)), link.path).toBe(true);
		}
	});

	it('writes absolute, escaped URLs', () => {
		const xml = sitemapXml('https://jobs.example.com', ['/', '/pricing', '/a&b']);
		expect(xml).toContain('<loc>https://jobs.example.com/</loc>');
		expect(xml).toContain('<loc>https://jobs.example.com/pricing</loc>');
		expect(xml).toContain('<loc>https://jobs.example.com/a&amp;b</loc>');
	});
});

describe('guide descriptions', () => {
	it('takes the opening paragraph as plain text', () => {
		const text = guideDescription(
			'# Title\n\nSome **bold** text with a [link](/somewhere)\nover two lines.\n\nMore.'
		);
		expect(text).toBe('Some bold text with a link over two lines.');
	});

	it('cuts a long paragraph at a word', () => {
		const text = guideDescription(`# T\n\n${'word '.repeat(80)}`);
		expect(text.length).toBeLessThanOrEqual(161);
		expect(text.endsWith('word…')).toBe(true);
	});

	it('gives every section a description', () => {
		for (const section of guideSections) {
			expect(guideDescription(section.markdown).length, section.slug).toBeGreaterThan(40);
		}
	});
});
