/**
 * The two fixes the first sweep asked for: a country out of free-text
 * locations (Greenhouse came out 2% known) and one row per opening instead of
 * one per office (12% of the corpus were copies).
 */
import { describe, expect, it } from 'vitest';
import { countryFromLocation } from '../geo.js';
import { mergeOfficeCopies } from '../merge.js';
import type { AtsPosting } from '../types.js';

describe('countryFromLocation', () => {
	it('reads cities, states, provinces and countries, trying the last part first', () => {
		expect(countryFromLocation('Dublin')).toBe('IE');
		expect(countryFromLocation('San Francisco, CA')).toBe('US');
		expect(countryFromLocation('New York, NY')).toBe('US');
		expect(countryFromLocation('Remote - US')).toBe('US');
		expect(countryFromLocation('Remote - Netherlands')).toBe('NL');
		expect(countryFromLocation('London, UK')).toBe('GB');
		expect(countryFromLocation('London, England, United Kingdom')).toBe('GB');
		expect(countryFromLocation('Toronto, ON')).toBe('CA');
		expect(countryFromLocation('Toronto, Ontario, Canada')).toBe('CA');
		expect(countryFromLocation('Amsterdam, NL')).toBe('NL');
		expect(countryFromLocation('Amsterdam, Netherlands')).toBe('NL');
		expect(countryFromLocation('Berlin, Germany')).toBe('DE');
		expect(countryFromLocation('Bengaluru, Karnataka, India')).toBe('IN');
		expect(countryFromLocation('Remote (Europe)')).toBeNull();
		expect(countryFromLocation('Remote')).toBeNull();
		expect(countryFromLocation('')).toBeNull();
		expect(countryFromLocation(null)).toBeNull();
	});

	it('does not read a US state as a country or a bare unknown code as one', () => {
		expect(countryFromLocation('Indianapolis, IN')).toBe('US');
		expect(countryFromLocation('Wilmington, DE')).toBe('US');
		expect(countryFromLocation('Remote - EU')).toBeNull();
		expect(countryFromLocation('Remote - EMEA')).toBeNull();
	});
});

const posting = (over: Partial<AtsPosting>): AtsPosting => ({
	externalId: '1',
	title: 'Senior Engineer',
	companyName: 'Acme',
	locationText: 'Dublin',
	city: null,
	countryCode: 'IE',
	countryCodes: ['IE'],
	locations: [{ text: 'Dublin', city: null, countryCode: 'IE' }],
	workLocation: 'onsite',
	employmentType: null,
	hoursCommitment: null,
	experienceLevel: null,
	hoursMin: null,
	hoursMax: null,
	salaryMin: null,
	salaryMax: null,
	salaryCurrency: null,
	salaryPeriod: null,
	department: null,
	contentText: 'Build things.',
	applyUrl: null,
	sourceUrl: 'https://x/1',
	publishedAt: new Date('2026-11-01T00:00:00Z'),
	providerUpdatedAt: null,
	raw: { id: 1 },
	...over
});

describe('mergeOfficeCopies', () => {
	it('merges copies with the same title and text into the smallest id, keeping every office', () => {
		const merged = mergeOfficeCopies([
			posting({
				externalId: '30',
				locationText: 'Remote - US',
				countryCode: 'US',
				countryCodes: ['US'],
				locations: [{ text: 'Remote - US', city: null, countryCode: 'US' }],
				workLocation: 'remote',
				publishedAt: new Date('2026-11-05T00:00:00Z')
			}),
			posting({ externalId: '9', sourceUrl: 'https://x/9' }),
			posting({
				externalId: '12',
				locationText: 'Amsterdam',
				countryCode: 'NL',
				countryCodes: ['NL'],
				locations: [{ text: 'Amsterdam', city: null, countryCode: 'NL' }]
			})
		]);
		expect(merged).toHaveLength(1);
		const m = merged[0];
		expect(m.externalId).toBe('9');
		expect(m.sourceUrl).toBe('https://x/9');
		expect(m.countryCode).toBe('IE');
		expect(m.countryCodes.sort()).toEqual(['IE', 'NL', 'US']);
		expect(m.locations.map((l) => l.text)).toEqual(['Dublin', 'Amsterdam', 'Remote - US']);
		expect(m.locationText).toBe('Dublin | Amsterdam | Remote - US');
		expect(m.workLocation).toBe('remote');
		expect(m.publishedAt?.toISOString()).toBe('2026-11-01T00:00:00.000Z');
		expect((m.raw as Record<string, unknown>).merged_external_ids).toEqual(['12', '30']);
	});

	it('leaves different openings alone', () => {
		const merged = mergeOfficeCopies([
			posting({ externalId: '1' }),
			posting({ externalId: '2', title: 'Staff Engineer' }),
			posting({ externalId: '3', contentText: 'Build other things.' })
		]);
		expect(merged.map((p) => p.externalId)).toEqual(['1', '2', '3']);
	});

	describe('with the rows the board already has', () => {
		const rows = (entries: [string, string][]) => new Map(entries);

		it('keeps the row when the office holding its id is delisted', () => {
			// Row 9 was merged from 9, 12 and 30; office 9 is gone today.
			const merged = mergeOfficeCopies(
				[
					posting({ externalId: '30', sourceUrl: 'https://x/30' }),
					posting({ externalId: '12', sourceUrl: 'https://x/12' })
				],
				rows([
					['9', '9'],
					['12', '9'],
					['30', '9']
				])
			);
			expect(merged).toHaveLength(1);
			expect(merged[0].externalId).toBe('9');
			expect(merged[0].sourceUrl).toBe('https://x/12');
			expect((merged[0].raw as Record<string, unknown>).merged_external_ids).toEqual(['12', '30']);
		});

		it('keeps the row when only one copy is left', () => {
			const merged = mergeOfficeCopies(
				[posting({ externalId: '12', sourceUrl: 'https://x/12' })],
				rows([
					['9', '9'],
					['12', '9']
				])
			);
			expect(merged.map((p) => p.externalId)).toEqual(['9']);
			expect((merged[0].raw as Record<string, unknown>).merged_external_ids).toEqual(['12']);
		});

		it('keeps the row when a new office gets a smaller id', () => {
			const merged = mergeOfficeCopies(
				[posting({ externalId: '4' }), posting({ externalId: '9', sourceUrl: 'https://x/9' })],
				rows([['9', '9']])
			);
			expect(merged.map((p) => p.externalId)).toEqual(['9']);
			expect(merged[0].sourceUrl).toBe('https://x/9');
			expect((merged[0].raw as Record<string, unknown>).merged_external_ids).toEqual(['4']);
		});

		it('gives a row to one group when its copies have drifted apart', () => {
			const merged = mergeOfficeCopies(
				[
					posting({ externalId: '12' }),
					posting({ externalId: '30', contentText: 'Build other things.' })
				],
				rows([
					['9', '9'],
					['12', '9'],
					['30', '9']
				])
			);
			expect(merged.map((p) => p.externalId).sort()).toEqual(['30', '9']);
		});

		it('does not hand a listed row to a copy that left it', () => {
			const merged = mergeOfficeCopies(
				[posting({ externalId: '9' }), posting({ externalId: '12', title: 'Staff Engineer' })],
				rows([
					['9', '9'],
					['12', '9']
				])
			);
			expect(merged.map((p) => p.externalId).sort()).toEqual(['12', '9']);
		});
	});
});
