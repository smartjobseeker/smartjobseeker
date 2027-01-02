/**
 * `locationPlaces` and `postingPlaces`: the sweep's typed countries read off a
 * location the way stage 2 needs them (planning/CORPUS-MATCHING.md, region-
 * fenced remote postings), on cases taken from the open corpus of 2026-11-13.
 */
import { describe, expect, it } from 'vitest';
import { locationPlaces, postingPlaces, postingRegions } from '../geo.js';

const countries = (text: string) => locationPlaces(text).countries;

describe('locationPlaces', () => {
	it('reads what the sweep missed: brackets, UK, lists and more country names', () => {
		expect(countries('Remote (Canada)')).toEqual(['CA']);
		expect(countries('Remote - UK')).toEqual(['GB']);
		expect(countries('Remote, UK')).toEqual(['GB']);
		expect(countries('Republic of Ireland (Remote)')).toEqual(['IE']);
		expect(countries('[Hybrid] Sofia, Bulgaria')).toEqual(['BG']);
		expect(countries('Novi Sad,Vojvodina,Serbia')).toEqual(['RS']);
		expect(countries('Remote (Bulgaria, Canada, Ireland, United Kingdom, United States)')).toEqual([
			'BG',
			'CA',
			'IE',
			'GB',
			'US'
		]);
		expect(countries('Remote - USA or Canada')).toEqual(['US', 'CA']);
		expect(countries('Remote (United States | Canada)')).toEqual(['US', 'CA']);
		expect(countries('Australia & New Zealand')).toEqual(['AU', 'NZ']);
		expect(countries('Netherlands > Almere')).toEqual(['NL']);
		expect(countries('North America, EU, UK')).toEqual(['GB']);
		expect(locationPlaces('North America, EU, UK').regions).toContain('NL');
		expect(countries('Utica-Rome NY Hybrid or Remote')).toEqual(['US']);
		expect(countries('United States, United Kingdom, or, The European Union')).toEqual([
			'US',
			'GB'
		]);
		expect(countries('Remote in the United States')).toEqual(['US']);
		expect(countries('Remote (United States - Select States)')).toEqual(['US']);
		expect(countries('Louisiana US (Remote)')).toEqual(['US']);
		expect(countries('San Francisco Bay Area')).toEqual(['US']);
		expect(countries('Dakar, Senegal')).toEqual(['SN']);
		expect(countries('Paris Office')).toEqual(['FR']);
		expect(countries('In office • New York City')).toEqual(['US']);
		expect(countries('United States -Remote')).toEqual(['US']);
		expect(countries('Netherlands -Remote')).toEqual(['NL']);
		expect(countries('Ajman, UAE')).toEqual(['AE']);
		expect(countries('Ho Chi Minh City, Ho Chi Minh City, Vietnam')).toEqual(['VN']);
	});

	it('reads country names in the languages the European boards write in', () => {
		expect(countries('Bergen op Zoom, Noord-Brabant, Nederland')).toEqual(['NL']);
		expect(countries('Arlon, Luxembourg, Belgique')).toEqual(['BE']);
		expect(countries('Amsterdam, Abu Dhabi, Verenigde Arabische Emiraten')).toEqual(['AE']);
		expect(countries('The Hague')).toEqual(['NL']);
	});

	it('lets the last part decide a place, so a state or province is not a country', () => {
		expect(countries('Atlanta, Georgia, United States')).toEqual(['US']);
		expect(countries('Georgia')).toEqual(['US']);
		expect(countries('Sydney, New South Wales, Australia')).toEqual(['AU']);
		expect(countries('Holland, MI')).toEqual(['US']);
		expect(countries('739 Paw Paw Drive, Holland MI 49423')).toEqual(['US']);
		expect(countries('New Holland Road, PA')).toEqual(['US']);
		expect(countries('London, Ontario')).toEqual(['CA']);
		expect(countries('Melbourne, FL')).toEqual(['US']);
		expect(countries('Ontario, California')).toEqual(['US']);
		expect(countries('Central Jersey/NJ, New Jersey, United States')).toEqual(['US']);
		expect(countries("LA SEYNE SUR MER, Provence-Alpes-Côte d'Azur, France")).toEqual(['FR']);
		expect(countries('New Castle, DE 19720 | 39.66 | -75.59')).toEqual(['US']);
		expect(countries('Belo Horizonte, MG')).toEqual(['BR']);
		expect(countries('VA - Norfolk')).toEqual(['US']);
		expect(countries('Longmont, Co')).toEqual(['US']);
		expect(countries('In-Office')).toEqual([]);
		expect(countries('Bangalore, IN')).toEqual(['IN']);
		expect(countries('Darmstadt, DE')).toEqual(['US']);
		expect(locationPlaces('Darmstadt, DE', 'DE').countries).toEqual(['DE']);
		expect(countries('CA - San Francisco')).toEqual(['US']);
	});

	it('reads a leading code as the country of the city after it', () => {
		expect(countries('DE-Munich-MSO')).toEqual(['DE']);
		expect(countries('DE-Berlin-Trion Building')).toEqual(['DE']);
		expect(countries('CA - Toronto')).toEqual(['CA']);
		expect(countries('US-CA-Dublin')).toEqual(['US']);
		expect(countries('NZ: Wellington: Xero One (19-23 Taranaki St)')).toEqual(['NZ']);
		expect(countries('Indianapolis, IN')).toEqual(['US']);
	});

	it('reads a region as its countries, apart from the countries named', () => {
		const europe = locationPlaces('Remote - Europe');
		expect(europe.countries).toEqual([]);
		expect(europe.regions).toContain('NL');
		expect(locationPlaces('EMEA - Remote').regions).toContain('NL');
		expect(locationPlaces('Latam (Remote)').regions).toContain('AR');
		expect(locationPlaces('Latam (Remote)').regions).not.toContain('NL');
		expect(locationPlaces('AMER - Remote').regions).toContain('US');
		expect(locationPlaces('Central & Eastern Europe').regions).not.toContain('NL');
		expect(locationPlaces('Central & Eastern Europe').regions).toContain('PL');
		const three = locationPlaces('UNITED STATES - Remote, EMEA - Remote, LATAM - Remote');
		expect(three.countries).toEqual(['US']);
		expect(three.regions).toContain('NL');
		expect(three.regions).toContain('AR');
		const serbia = locationPlaces('Novi Sad, South Bačka, Serbia, EMEA');
		expect(serbia.countries).toEqual(['RS']);
		expect(serbia.regions).toContain('NL');
		expect(locationPlaces('San Francisco, Los Angeles, Remote - Europe').countries).toEqual(['US']);
	});

	it('says when a job is open anywhere, but not when it is anywhere in a list', () => {
		expect(locationPlaces('Remote, Global').anywhere).toBe(true);
		expect(locationPlaces('Worldwide').anywhere).toBe(true);
		expect(locationPlaces('Anywhere in the World').anywhere).toBe(true);
		expect(locationPlaces('Anywhere in the United States').anywhere).toBe(false);
		const list = locationPlaces('Anywhere in France, Belgium, Spain');
		expect(list.anywhere).toBe(false);
		expect(list.countries).toEqual(['FR', 'BE', 'ES']);
		const two = locationPlaces('Anywhere in Europe and South America');
		expect(two.anywhere).toBe(false);
		expect(two.regions).toContain('NL');
		expect(two.regions).toContain('AR');
	});

	it('names nothing for a text with no place in it', () => {
		expect(countries('Remote')).toEqual([]);
		expect(countries('BLANK,BLANK,Multiple Locations')).toEqual([]);
		expect(countries('join us')).toEqual([]);
		expect(countries('Virtual Preparatory Academy of Florida')).toEqual([]);
		expect(countries('')).toEqual([]);
	});
});

describe('postingPlaces', () => {
	it('keeps the typed country first and adds what the texts name', () => {
		expect(postingPlaces('US', ['Remote (Canada)'])).toEqual({
			countryCode: 'US',
			countryCodes: ['US', 'CA']
		});
		expect(postingPlaces(null, ['Remote - UK', 'Dublin'])).toEqual({
			countryCode: 'GB',
			countryCodes: ['GB', 'IE']
		});
	});

	it('leaves a region out: the countries named only', () => {
		expect(postingPlaces(null, ['Remote - Europe'])).toEqual({
			countryCode: null,
			countryCodes: []
		});
		expect(postingPlaces('PL', ['Remote EMEA']).countryCodes).toEqual(['PL']);
	});

	it('keeps the countries of a job also open anywhere', () => {
		expect(postingPlaces(null, ['Remote Anywhere', 'Amsterdam']).countryCodes).toEqual(['NL']);
	});
});

describe('postingRegions', () => {
	it('stores a region as its countries, apart from the countries named', () => {
		const emea = postingRegions('PL', ['Remote EMEA']);
		expect(emea).toContain('NL');
		expect(emea).toContain('PL');
		expect(postingRegions(null, ['Latam (Remote)'])).toContain('AR');
		expect(postingRegions(null, ['Latam (Remote)'])).not.toContain('NL');
	});

	it('reads every text, and nothing from a text without a region', () => {
		expect(postingRegions(null, ['Amsterdam', 'Remote - Europe'])).toContain('NL');
		expect(postingRegions(null, ['Remote (Canada)', null, ''])).toEqual([]);
		expect(postingRegions(null, [])).toEqual([]);
	});
});
