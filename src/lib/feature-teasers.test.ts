import { existsSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { featureTeaserFor, featureTeasers, safeRedirectPath } from './feature-teasers.ts';
import { getGuideSection } from './guide/index.ts';

describe('featureTeaserFor', () => {
	it('picks the most specific teaser', () => {
		expect(featureTeaserFor('/jobs/import/devices')?.title).toBe('Devices');
		expect(featureTeaserFor('/jobs/import')?.title).toBe('Job Import');
		expect(featureTeaserFor('/jobs/123')?.title).toBe('Job Matches');
		expect(featureTeaserFor('/applications/salary')?.title).toBe('Salary Prep');
		expect(featureTeaserFor('/applications/42')?.title).toBe('Applications');
	});

	it('ignores the query, the fragment and a trailing slash', () => {
		expect(featureTeaserFor('/jobs?minScore=50')?.title).toBe('Job Matches');
		expect(featureTeaserFor('/profile/share#links')?.title).toBe('Share Links');
		expect(featureTeaserFor('/jobs/import/devices/')?.title).toBe('Devices');
	});

	it('matches whole path segments only', () => {
		expect(featureTeaserFor('/jobsearch')).toBeNull();
		expect(featureTeaserFor('/profiles')).toBeNull();
	});

	it('has nothing for pages that only an account holder wants', () => {
		expect(featureTeaserFor('/home')).toBeNull();
		expect(featureTeaserFor('/data/delete')).toBeNull();
		expect(featureTeaserFor(null)).toBeNull();
	});

	it('links every teaser to a guide section that exists', () => {
		for (const teaser of featureTeasers) {
			expect(getGuideSection(teaser.guide), teaser.title).toBeDefined();
		}
	});
});

describe('safeRedirectPath', () => {
	it('keeps a path on this site', () => {
		expect(safeRedirectPath('/jobs/import/devices')).toBe('/jobs/import/devices');
		expect(safeRedirectPath('/jobs?minScore=50')).toBe('/jobs?minScore=50');
	});

	it('refuses anything that could leave the site', () => {
		expect(safeRedirectPath('https://example.com')).toBeNull();
		expect(safeRedirectPath('//example.com')).toBeNull();
		expect(safeRedirectPath('/\\example.com')).toBeNull();
		expect(safeRedirectPath('/foo\\bar')).toBeNull();
		expect(safeRedirectPath('/\u0000x')).toBeNull();
		expect(safeRedirectPath('')).toBeNull();
		expect(safeRedirectPath(null)).toBeNull();
	});
});

describe('feature card pictures', () => {
	const dir = join(dirname(fileURLToPath(import.meta.url)), 'components/site/teaser-pictures');
	const sizes = JSON.parse(readFileSync(join(dir, 'pictures.json'), 'utf8')) as Record<
		string,
		{ width: number; height: number; cut: boolean }
	>;

	it('has both themes and a size for every picture a card names', () => {
		const named = featureTeasers.flatMap((teaser) => (teaser.picture ? [teaser.picture] : []));
		expect(named.length).toBeGreaterThan(0);
		for (const picture of named) {
			expect(sizes[picture.name], picture.name).toBeDefined();
			expect(existsSync(join(dir, `${picture.name}-light.webp`)), picture.name).toBe(true);
			expect(existsSync(join(dir, `${picture.name}-dark.webp`)), picture.name).toBe(true);
			expect(picture.alt.length, picture.name).toBeGreaterThan(20);
		}
	});

	it('keeps no picture that no card uses', () => {
		const used = new Set(featureTeasers.map((teaser) => teaser.picture?.name));
		for (const name of Object.keys(sizes)) expect(used.has(name), name).toBe(true);
	});
});
