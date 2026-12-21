import { describe, expect, it } from 'vitest';
import { deviceLanguages, deviceLocaleEnv, deviceTimeZone } from '../sjs-browser-locale';

describe('deviceTimeZone', () => {
	it('takes a time zone the runtime knows', () => {
		expect(deviceTimeZone('Europe/Amsterdam')).toBe('Europe/Amsterdam');
		expect(deviceTimeZone(' America/Argentina/Buenos_Aires ')).toBe(
			'America/Argentina/Buenos_Aires'
		);
		expect(deviceTimeZone('UTC')).toBe('UTC');
	});

	// It goes into a shell command and a compose file.
	it('leaves out anything else', () => {
		expect(deviceTimeZone(null)).toBeNull();
		expect(deviceTimeZone('')).toBeNull();
		expect(deviceTimeZone('Mars/Olympus')).toBeNull();
		expect(deviceTimeZone("Europe/Amsterdam'; rm -rf /")).toBeNull();
		expect(deviceTimeZone('Europe/Amsterdam"')).toBeNull();
	});
});

describe('deviceLanguages', () => {
	it('keeps a browser list as it is', () => {
		expect(deviceLanguages(['nl-NL', 'nl', 'en-US', 'en'])).toBe('nl-NL,nl,en-US,en');
	});

	it('adds the language after a regional tag, as Chrome lists it', () => {
		expect(deviceLanguages(['nl-NL'])).toBe('nl-NL,nl');
		expect(deviceLanguages(['de-DE', 'en-GB'])).toBe('de-DE,de,en-GB,en');
		// Not where the list has it further on.
		expect(deviceLanguages(['en-GB', 'nl', 'en'])).toBe('en-GB,nl,en');
	});

	it('drops what is not a tag, and repeats', () => {
		expect(deviceLanguages(['nl-NL', 'NL-nl', '', null, 'x"y', 'nl'])).toBe('nl-NL,nl');
		expect(deviceLanguages([])).toBeNull();
		expect(deviceLanguages(['$(id)'])).toBeNull();
	});

	it('keeps a browser-sized list', () => {
		expect(deviceLanguages(['aa', 'bb', 'cc', 'dd', 'ee', 'ff', 'gg'])?.split(',')).toHaveLength(6);
	});
});

describe('deviceLocaleEnv', () => {
	it('names only what is known', () => {
		expect(deviceLocaleEnv({ timezone: 'Europe/Amsterdam', languages: 'nl-NL,nl' })).toEqual({
			TZ: 'Europe/Amsterdam',
			SJS_BROWSER_LANGUAGES: 'nl-NL,nl'
		});
		expect(deviceLocaleEnv({ timezone: null, languages: null })).toEqual({});
	});
});
