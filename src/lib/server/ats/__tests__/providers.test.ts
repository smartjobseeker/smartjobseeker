/**
 * Each provider's parser against a recorded payload from a real board
 * (2026-11-12: Stripe on Greenhouse, Spotify on Lever, Notion on Ashby, Dura
 * Vermeer on Recruitee), trimmed to two postings and shortened text. What is
 * pinned is the mapping into our vocabulary and that the text is the whole
 * posting as plain text, since that is what the tsvector and the extraction
 * prompt read.
 */
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { decodeEntities, htmlToText } from '../html-text.js';
import {
	countryCodeFrom,
	employmentTypeFrom,
	experienceLevelFrom,
	hoursCommitmentFrom,
	toDate,
	toInt,
	workLocationFrom
} from '../normalize.js';
import { parseAshby } from '../providers/ashby.js';
import { greenhouseWorkLocation, parseGreenhouse } from '../providers/greenhouse.js';
import { parseLever } from '../providers/lever.js';
import { parseRecruitee } from '../providers/recruitee.js';
import { fixMojibake, oldestPublished, parseRemoteOk } from '../providers/remoteok.js';
import { flagCountries, parseWeWorkRemotely } from '../providers/we-work-remotely.js';

const fixture = (name: string) =>
	JSON.parse(readFileSync(new URL(`./fixtures/${name}.json`, import.meta.url), 'utf8'));

describe('greenhouse', () => {
	const postings = parseGreenhouse(fixture('greenhouse-stripe'), 'stripe');

	it('maps the listing and decodes the entity-escaped content', () => {
		expect(postings).toHaveLength(2);
		const p = postings[0];
		expect(p.externalId).toMatch(/^\d+$/);
		expect(p.companyName).toBe('Stripe');
		expect(p.sourceUrl).toContain('gh_jid=');
		expect(p.publishedAt).toBeInstanceOf(Date);
		expect(p.contentText.length).toBeGreaterThan(100);
		expect(p.contentText).not.toMatch(/<[a-z]+>/);
		expect(p.contentText).not.toContain('&lt;');
		// Stripe's offices carry no location; the country comes out of "Dublin".
		expect(p.countryCode).toBe('IE');
		expect(p.countryCodes).toEqual(['IE']);
		expect(p.locations).toEqual([{ text: 'Dublin', city: null, countryCode: 'IE' }]);
	});

	it('keeps the payload in raw without the content', () => {
		const raw = postings[0].raw as Record<string, unknown>;
		expect(raw.content).toBeUndefined();
		expect(raw.absolute_url).toBe(postings[0].sourceUrl);
	});

	it('reads the work mode from a metadata value, never from its name', () => {
		const mode = (location: string | null, ...fields: [string, unknown][]) =>
			greenhouseWorkLocation(
				location,
				fields.map(([name, value]) => ({ name, value }))
			);
		expect(mode('Dublin', ['Remote', false])).toBeNull();
		expect(mode('Dublin', ['Remote Worker', 'false'])).toBeNull();
		expect(mode('Dublin', ['Remote Options', null])).toBeNull();
		expect(mode('Dublin', ['Target Remote Countries', []])).toBeNull();
		expect(mode('Dublin', ['Job Location Type (Hybrid, onsite, remote)', 'Onsite'])).toBe('onsite');
		expect(mode('Dublin', ['Work Arrangement', ['Hybrid']])).toBe('hybrid');
		expect(mode('Dublin', ['Workplace Type', 'Remote'])).toBe('remote');
		expect(mode('Dublin', ['Remote?', true])).toBe('remote');
		expect(mode('Dublin', ['Position open to remote', 'true'])).toBe('remote');
		// The location text is the job's own statement and is read first.
		expect(mode('Remote, Ireland', ['Workplace Type', 'Hybrid'])).toBe('remote');
		// A negation is no answer, and neither is prose kept in a metadata field.
		expect(mode('Dublin', ['Type', 'Non-Remote'])).toBeNull();
		expect(
			mode('Dublin', [
				'Job Description',
				`Onsite support for our office.\nRemote support elsewhere.`
			])
		).toBeNull();
		expect(
			mode('Dublin', [
				'Project description',
				`${'Enterprise architecture. '.repeat(5)}Hybrid cloud.`
			])
		).toBeNull();
		expect(
			mode('Dublin', ['Additional Locations', ['x'.repeat(120), 'Remote - Texas, United States']])
		).toBe('remote');
	});
});

describe('lever', () => {
	const postings = parseLever(fixture('lever-spotify'), 'spotify');

	it('maps country, workplace and commitment and joins the text sections', () => {
		expect(postings).toHaveLength(2);
		const p = postings[0];
		expect(p.companyName).toBe('spotify');
		expect(p.countryCode).toBe('US');
		expect(['remote', 'hybrid', 'onsite']).toContain(p.workLocation);
		expect(p.employmentType).toBe('permanent');
		expect(p.sourceUrl).toMatch(/^https:\/\/jobs\.lever\.co\/spotify\//);
		expect(p.publishedAt).toBeInstanceOf(Date);
		// The lists' headings are part of the posting text.
		expect(p.contentText).toContain("What You'll Do");
		expect((p.raw as Record<string, unknown>).lists).toBeUndefined();
	});
});

describe('ashby', () => {
	const postings = parseAshby(fixture('ashby-notion'), 'notion');

	it('maps employment type, remote flag and the postal address', () => {
		expect(postings.length).toBeGreaterThan(0);
		const p = postings[0];
		expect(p.companyName).toBe('notion');
		expect(p.employmentType).toBe('permanent');
		expect(p.hoursCommitment).toBe('fulltime');
		expect(p.countryCode).toBe('US');
		expect(p.city).toBe('San Francisco');
		expect(p.workLocation).toBe('remote');
		expect(p.locations.length).toBeGreaterThan(1);
		expect(p.locations[1].city).toBe('New York');
		expect(p.countryCodes).toEqual(['US']);
		expect(p.sourceUrl).toMatch(/^https:\/\/jobs\.ashbyhq\.com\/notion\//);
		expect(p.contentText.length).toBeGreaterThan(50);
	});

	it('skips unlisted postings', () => {
		const body = fixture('ashby-notion');
		body.jobs[0].isListed = false;
		expect(parseAshby(body, 'notion')).toHaveLength(postings.length - 1);
	});
});

describe('recruitee', () => {
	const postings = parseRecruitee(fixture('recruitee-duravermeer'), 'duravermeer');

	it('maps the closed vocabularies, hours and salary', () => {
		expect(postings).toHaveLength(2);
		const withSalary = postings.find((p) => p.salaryMin != null)!;
		expect(withSalary.companyName).toBe('Dura Vermeer');
		expect(withSalary.countryCode).toBe('NL');
		expect(withSalary.workLocation).toBe('hybrid');
		expect(withSalary.employmentType).toBe('permanent');
		expect(withSalary.hoursCommitment).toBe('fulltime');
		expect(withSalary.experienceLevel).toBe('mid');
		expect(withSalary.hoursMin).toBe(32);
		expect(withSalary.hoursMax).toBe(40);
		expect(withSalary.salaryMin).toBe(4292);
		expect(withSalary.salaryMax).toBe(6257);
		expect(withSalary.salaryCurrency).toBe('EUR');
		expect(withSalary.salaryPeriod).toBe('month');
		expect(withSalary.publishedAt).toBeInstanceOf(Date);
		expect(withSalary.sourceUrl).toMatch(/^https:\/\/duravermeer\.recruitee\.com\/o\//);
	});

	it('joins description and requirements and drops the translations from raw', () => {
		const p = postings[0];
		expect(p.contentText.length).toBeGreaterThan(200);
		expect(p.contentText).not.toMatch(/<[a-z]+>/);
		const raw = p.raw as Record<string, unknown>;
		expect(raw.description).toBeUndefined();
		expect(raw.translations).toBeUndefined();
	});

	it('leaves the currency null when there is no amount', () => {
		const without = postings.find((p) => p.salaryMin == null)!;
		expect(without.salaryCurrency).toBeNull();
	});
});

describe('normalize', () => {
	it('employment type', () => {
		expect(employmentTypeFrom('fulltime_permanent')).toBe('permanent');
		expect(employmentTypeFrom('parttime_fixed_term')).toBe('temporary');
		expect(employmentTypeFrom('FullTime')).toBe('permanent');
		expect(employmentTypeFrom('Intern')).toBe('internship');
		expect(employmentTypeFrom('Contract')).toBe('contract');
		expect(employmentTypeFrom('freelance')).toBe('contract');
		expect(employmentTypeFrom('Short Term')).toBe('temporary');
		expect(employmentTypeFrom(null)).toBeNull();
		expect(employmentTypeFrom('Volunteer')).toBeNull();
	});

	it('hours, workplace, experience', () => {
		expect(hoursCommitmentFrom('parttime_permanent')).toBe('parttime');
		expect(hoursCommitmentFrom('Full-time')).toBe('fulltime');
		expect(hoursCommitmentFrom('Contract')).toBeNull();
		expect(workLocationFrom('OnSite')).toBe('onsite');
		expect(workLocationFrom('Hybrid')).toBe('hybrid');
		expect(workLocationFrom('Remote - EMEA')).toBe('remote');
		expect(workLocationFrom('Dublin')).toBeNull();
		expect(experienceLevelFrom('student_college')).toBe('entry');
		expect(experienceLevelFrom('experienced')).toBe('senior');
		expect(experienceLevelFrom('manager')).toBe('lead');
	});

	it('numbers, dates, countries', () => {
		expect(toInt('4291.63')).toBe(4292);
		expect(toInt('')).toBeNull();
		expect(toDate('2026-11-12 10:10:45 UTC')?.toISOString()).toBe('2026-11-12T10:10:45.000Z');
		expect(toDate(1792767640768)).toBeInstanceOf(Date);
		expect(toDate('nope')).toBeNull();
		expect(countryCodeFrom('United States')).toBe('US');
		expect(countryCodeFrom('nl')).toBe('NL');
		expect(countryCodeFrom('Atlantis')).toBeNull();
	});
});

describe('htmlToText', () => {
	it('keeps the line structure and marks list items', () => {
		const text = htmlToText('<p>Hello&nbsp;there</p><ul><li>One</li><li>Two</li></ul><p>End</p>');
		expect(text).toBe('Hello there\n\n- One\n- Two\n\nEnd');
	});

	it('drops scripts and decodes entities', () => {
		expect(htmlToText('<script>x()</script><p>a &amp; b</p>')).toBe('a & b');
		expect(decodeEntities('&lt;p&gt;x &amp; y&lt;/p&gt;')).toBe('<p>x & y</p>');
	});
});

describe('remoteok', () => {
	// Recorded 2026-11-14: the terms element and three postings, text shortened.
	const postings = parseRemoteOk(fixture('remoteok'));

	it('skips the terms element and maps each posting as remote', () => {
		expect(postings).toHaveLength(3);
		const p = postings[1];
		expect(p.externalId).toBe('1137703');
		expect(p.title).toBe('Account Executive Enterprise');
		expect(p.companyName).toBe('Harvey');
		expect(p.workLocation).toBe('remote');
		expect(p.experienceLevel).toBeNull();
		expect(p.sourceUrl).toMatch(/^https:\/\/remoteok\.com\/remote-jobs\//i);
		expect(p.publishedAt?.toISOString()).toBe('2026-11-08T00:00:03.000Z');
		expect(p.contentText).not.toMatch(/<[a-z]+>/);
		expect((p.raw as Record<string, unknown>).description).toBeUndefined();
	});

	it('keeps a plausible yearly USD salary and drops the rest', () => {
		expect(postings[1]).toMatchObject({
			salaryMin: 380000,
			salaryMax: 420000,
			salaryCurrency: 'USD',
			salaryPeriod: 'year'
		});
		// 21 a year, and 4,000 (a monthly intern wage) are not yearly USD.
		for (const p of [postings[0], postings[2]]) {
			expect(p).toMatchObject({ salaryMin: null, salaryMax: null, salaryCurrency: null });
		}
	});

	it('undoes UTF-8 read as Latin-1 and reads the country from the location', () => {
		expect(postings[0].locationText).toBe('München');
		expect(postings[0].countryCodes).toEqual(['DE']);
		expect(postings[1].locationText).toBeNull();
		expect(postings[1].countryCodes).toEqual([]);
		expect(fixMojibake('Zürich')).toBe('Zürich');
		expect(fixMojibake('naïve “quote”')).toBe('naïve “quote”');
	});

	it('gives the sweep the window it lists', () => {
		expect(oldestPublished(postings)?.toISOString()).toBe('2026-11-03T16:00:25.000Z');
		expect(oldestPublished([])).toBeNull();
	});
});

describe('we-work-remotely', () => {
	// Recorded 2026-11-14 from the category feeds: three postings, text shortened,
	// and a copy of the third with a past expiry.
	const xml = readFileSync(new URL('./fixtures/we-work-remotely.rss', import.meta.url), 'utf8');
	const postings = parseWeWorkRemotely(xml, new Date('2026-11-14T12:00:00Z'));

	it('splits company from title, keys on the posting path and skips the expired one', () => {
		expect(postings.map((p) => p.externalId)).toEqual([
			'metics-media-content-creator-youtube',
			'lemon-io-senior-magento-developer',
			'dataannotation-tech-ft-pt-remote-ai-prompt-engineering-evaluation-will-train'
		]);
		const p = postings[0];
		expect(p.companyName).toBe('Metics Media');
		expect(p.title).toBe('Content Creator - Youtube');
		expect(p.workLocation).toBe('remote');
		expect(p.department).toBe('All Other Remote');
		expect(p.sourceUrl).toBe(
			'https://weworkremotely.com/remote-jobs/metics-media-content-creator-youtube'
		);
		expect(p.publishedAt?.toISOString()).toBe('2026-11-13T13:59:29.000Z');
		expect(p.contentText.length).toBeGreaterThan(100);
		expect(p.contentText).not.toMatch(/<[a-z]+[ >]/);
	});

	it('reads the type as employment and hours', () => {
		expect(postings[0]).toMatchObject({ employmentType: 'permanent', hoursCommitment: 'fulltime' });
		expect(postings[1]).toMatchObject({ employmentType: 'contract', hoursCommitment: null });
	});

	it('takes countries from the flags, else from the region, and never from state', () => {
		// "Anywhere in the World", state "Zug": no country.
		expect(postings[0].locationText).toBe('Anywhere in the World');
		expect(postings[0].countryCodes).toEqual([]);
		// The flag list: 74 countries, United Kingdom as GB.
		expect(postings[1].countryCodes).toHaveLength(74);
		expect(postings[1].countryCodes).toEqual(expect.arrayContaining(['NL', 'GB', 'US']));
		expect(postings[1].locationText).toBe('Anywhere in the World');
		expect(postings[2].locationText).toBe('USA Only');
		expect(postings[2].countryCodes).toEqual(['US']);
	});

	it('takes the flags for the place of a job "anywhere in the world"', () => {
		const text = (region: string, country: string) =>
			parseWeWorkRemotely(
				`<rss><channel><item><title>Acme Corp: Engineer</title>
				<link>https://weworkremotely.com/remote-jobs/acme-corp-engineer</link>
				<region>${region}</region><country>${country}</country></item></channel></rss>`
			)[0].locationText;
		expect(text('Anywhere in the World', '🇮🇪 Ireland')).toBe('Ireland');
		expect(text('Anywhere in the World', '🇬🇧 Northern Ireland, 🇺🇸 USA')).toBe(
			'United Kingdom, United States'
		);
		expect(text('Europe Only', '🇮🇪 Ireland')).toBe('Europe Only');
	});

	it('reads a flag as its ISO code', () => {
		expect(flagCountries('🇳🇱 Netherlands, 🇩🇪 Germany, and 🇳🇱 again')).toEqual(['NL', 'DE']);
		expect(flagCountries(null)).toEqual([]);
	});
});
