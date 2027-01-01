import { describe, expect, it } from 'vitest';
import {
	abroadExamples,
	barePlaceText,
	locationPart,
	needsOffice,
	type JobPlace,
	type Reach
} from '../reach';

/** Lives in Haarlem and wants remote or hybrid work, 75 km around. */
const reach: Reach = {
	countries: ['NL'],
	workModes: ['remote', 'hybrid'],
	remoteAbroad: false,
	circles: [{ lat: 52.38, lon: 4.64, radiusKm: 75, country: 'NL' }],
	circleOnly: ['NL']
};

const job = (fields: Partial<JobPlace>): JobPlace => ({
	title: 'Engineer',
	company: 'Acme Corp',
	office_location: null,
	work_location: ['remote'],
	job_types: ['full_time'],
	...fields
});

const VELDHOVEN = { lat: 51.42, lon: 5.4, country: 'NL' };
const UTRECHT = { lat: 52.09, lon: 5.12, country: 'NL' };

describe('locationPart', () => {
	it('halves a remote job listed for another country, unless they work abroad', () => {
		const lisbon = job({ office_location: 'Lisbon, Portugal' });
		expect(locationPart(lisbon, reach, null)).toEqual({
			key: 'location',
			fit: 0.85,
			note: 'Remote, but listed for Lisbon, Portugal'
		});
		expect(locationPart(lisbon, { ...reach, remoteAbroad: true }, null).fit).toBe(1);
	});

	it('reads a fence in the title, and a region the country is in', () => {
		expect(locationPart(job({ title: 'Engineer - LATAM' }), reach, null).note).toBe(
			'Remote, but listed for LATAM'
		);
		expect(locationPart(job({ title: 'Engineer (EMEA)' }), reach, null).fit).toBe(1);
	});

	it('takes "anywhere" as a fit and no location as unknown', () => {
		expect(locationPart(job({ office_location: 'Worldwide' }), reach, null).fit).toBe(1);
		expect(locationPart(job({}), reach, null).fit).toBeNull();
	});

	it('does not hold a gig to the country its client is in', () => {
		const gig = job({ company: null, office_location: 'Ukraine', job_types: ['contract'] });
		expect(locationPart(gig, reach, null)).toEqual({
			key: 'location',
			fit: 1,
			note: 'Client in Ukraine'
		});
		expect(needsOffice(gig, reach)).toBe(false);
		// A company that names itself lists its own country.
		expect(locationPart({ ...gig, company: 'Acme Corp' }, reach, null).fit).toBe(0.85);
	});

	it('costs an office abroad the most', () => {
		const munich = job({ office_location: 'Munich, Germany', work_location: ['hybrid'] });
		expect(locationPart(munich, reach, null)).toEqual({
			key: 'location',
			fit: 0.2,
			note: 'In Munich, Germany'
		});
	});

	it('measures an office in the country, also one only the map knows', () => {
		const far = job({ office_location: 'Veldhoven', work_location: ['hybrid'] });
		expect(needsOffice(far, reach)).toBe(true);
		const part = locationPart(far, reach, VELDHOVEN);
		expect(part.fit).toBe(0.4);
		expect(part.note).toMatch(/^Veldhoven, about 11\d km away$/);
		const near = job({ office_location: 'Utrecht, Netherlands', work_location: ['hybrid'] });
		expect(locationPart(near, reach, UTRECHT).fit).toBe(1);
		// Unknown to the map as well: nothing to hold against it.
		expect(locationPart(far, reach, null).fit).toBeNull();
	});

	it('counts a job of several modes by the one they want', () => {
		const either = job({ office_location: 'Berlin, Germany', work_location: ['remote', 'hybrid'] });
		expect(locationPart(either, { ...reach, remoteAbroad: true }, null).fit).toBe(1);
		expect(
			locationPart(either, { ...reach, workModes: ['hybrid'], remoteAbroad: true }, null).fit
		).toBe(0.2);
	});
});

describe('abroadExamples', () => {
	it('leaves out the countries that are not abroad for this reader', () => {
		expect(abroadExamples(['NL'])).toEqual(['Remote (Canada)', 'Remote, US']);
		expect(abroadExamples(['CA'])).toEqual(['Remote, US', 'Remote (UK)']);
	});

	it('still gives two when nearly every country was picked', () => {
		expect(abroadExamples(['CA', 'US', 'GB', 'AU', 'IN'])).toHaveLength(2);
	});
});

describe('a note about a remote job elsewhere', () => {
	it.each([
		['Dallas, TX (Remote)', 'Dallas, TX'],
		['LATAM - Remote', 'LATAM'],
		['New York, NY or Remote', 'New York, NY'],
		['Remote (Canada)', 'Canada'],
		['Remote in the US', 'US']
	])('%s does not say remote twice', (office_location, place) => {
		expect(locationPart(job({ office_location }), reach, null).note).toBe(
			`Remote, but listed for ${place}`
		);
	});

	it('names the country when only the map knows it', () => {
		const zurich = job({ office_location: 'Zürich Metropolitan Area (Remote)' });
		expect(needsOffice(zurich, reach)).toBe(true);
		expect(locationPart(zurich, reach, { lat: 47.37, lon: 8.55, country: 'CH' }).note).toBe(
			'Remote, but listed for Zürich Metropolitan Area, Switzerland'
		);
	});
});

describe('barePlaceText', () => {
	it.each([
		['Zürich Metropolitan Area (Remote)', 'Zürich'],
		['San Francisco Bay Area', 'San Francisco'],
		['Greater Boston Area', 'Boston'],
		['Veldhoven', null],
		['Remote', null]
	])('%s is looked up as %s', (text, bare) => {
		expect(barePlaceText(text)).toBe(bare);
	});
});
