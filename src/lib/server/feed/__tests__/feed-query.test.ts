/**
 * The pure half of a feed run: a task's columns to query criteria, and a
 * corpus posting plus the model's extraction to the `jobData` upsertJob takes.
 */
import { describe, expect, it } from 'vitest';
import { normalizeJobType } from '#lib/data/job-normalize.ts';
import { MAX_JOBS_PER_RUN } from '#lib/import-tasks/limits.ts';
import {
	describeCriteria,
	feedCriteriaFrom,
	loosened,
	parseWhere,
	postingToJobData,
	withPreferences,
	withReach
} from '../feed-query.js';

describe('feedCriteriaFrom', () => {
	it('reads keywords, the typed filters and the where text; "any" and a full set mean no filter', () => {
		const c = feedCriteriaFrom({
			search_term: ' python react ',
			search_location: 'Netherlands, Germany, remote',
			search_filters: {
				work_location: ['remote', 'hybrid'],
				experience_level: ['mid', 'senior', 'lead'],
				employment_type: 'any',
				hours_commitment: ['fulltime', 'parttime'],
				time_posted: 'month'
			},
			max_jobs: 40
		});
		expect(c.terms).toBe('python react');
		expect(c.workLocations).toEqual(['remote', 'hybrid']);
		expect(c.experienceLevels).toEqual(['mid', 'senior', 'lead']);
		expect(c.employmentTypes).toEqual([]);
		expect(c.hoursCommitments).toEqual([]);
		expect(c.sinceDays).toBe(30);
		expect(c.countries).toEqual(['NL', 'DE']);
		expect(c.remoteAnywhere).toBe(true);
		expect(c.unreadLocations).toEqual([]);
		expect(c.limit).toBe(40);
	});

	it('splits the legacy job_type key into hours and employment, and defaults the limit', () => {
		const c = feedCriteriaFrom({
			search_term: null,
			search_location: null,
			search_filters: { job_type: ['fulltime', 'contract'] },
			max_jobs: null
		});
		expect(c.terms).toBeNull();
		expect(c.hoursCommitments).toEqual(['fulltime']);
		expect(c.employmentTypes).toEqual(['contract']);
		expect(c.countries).toEqual([]);
		expect(c.sinceDays).toBeNull();
		expect(c.limit).toBe(25);
	});

	it('never asks for more postings than one run takes', () => {
		const task = { search_term: null, search_location: null, search_filters: null };
		expect(feedCriteriaFrom({ ...task, max_jobs: 2_000_000 }).limit).toBe(MAX_JOBS_PER_RUN);
	});

	it('keeps the words it could not read as countries, for the log', () => {
		const w = parseWhere('Amsterdam, Narnia; worldwide');
		expect(w.countries).toEqual(['NL']);
		expect(w.remoteAnywhere).toBe(true);
		expect(w.unread).toEqual(['Narnia']);
	});

	it('reads a region a preferred place names as its countries', () => {
		// What a suggested feed task writes for a region the user picked.
		const w = parseWhere('Portugal, Benelux, remote');
		expect(w.countries.sort()).toEqual(['BE', 'LU', 'NL', 'PT']);
		expect(w.remoteAnywhere).toBe(true);
		expect(w.unread).toEqual([]);
	});

	const place = (kind: 'city' | 'country' | 'region', name: string, countries: string[]) => ({
		id: 1,
		kind,
		name,
		label: name,
		country: kind === 'region' ? null : countries[0],
		countries,
		lat: null,
		lon: null
	});

	it('reads picked places as their countries, a region as its members', () => {
		const c = feedCriteriaFrom({
			search_term: null,
			search_location: null,
			search_places: [
				place('city', 'Haarlem', ['NL']),
				place('region', 'Benelux', ['BE', 'NL', 'LU'])
			],
			search_remote_anywhere: true,
			search_filters: null,
			max_jobs: null
		});
		expect(c.countries.sort()).toEqual(['BE', 'LU', 'NL']);
		expect(c.remoteAnywhere).toBe(true);
		expect(c.unreadLocations).toEqual([]);
	});

	it('gives a place the same criteria as the text it replaces', () => {
		const fromText = feedCriteriaFrom({
			search_term: 'svelte',
			search_location: 'Portugal, Europe, remote',
			search_filters: null,
			max_jobs: null
		});
		const fromPlaces = feedCriteriaFrom({
			search_term: 'svelte',
			search_location: null,
			search_places: [
				place('country', 'Portugal', ['PT']),
				place(
					'region',
					'Europe',
					fromText.countries.filter((c) => c !== 'PT')
				)
			],
			search_remote_anywhere: true,
			search_filters: null,
			max_jobs: null
		});
		expect(fromPlaces.countries.sort()).toEqual(fromText.countries.sort());
		expect(fromPlaces.remoteAnywhere).toBe(fromText.remoteAnywhere);
	});

	it('reads a text left from before the picker next to the places', () => {
		const c = feedCriteriaFrom({
			search_term: null,
			search_location: 'Germany, remote',
			search_places: [place('country', 'Netherlands', ['NL'])],
			search_remote_anywhere: false,
			search_filters: null,
			max_jobs: null
		});
		expect(c.countries.sort()).toEqual(['DE', 'NL']);
		expect(c.remoteAnywhere).toBe(true);
	});

	it('describes itself in one line', () => {
		const c = feedCriteriaFrom({
			search_term: 'svelte',
			search_location: 'remote',
			search_filters: { work_location: 'remote' },
			max_jobs: 10
		});
		expect(describeCriteria(c)).toBe('"svelte", remote, any country, up to 10');
	});
});

describe('withReach', () => {
	const task = (search_location: string | null) =>
		feedCriteriaFrom({ search_term: null, search_location, search_filters: null, max_jobs: null });
	const home = { countries: ['NL'], remoteAbroad: false };

	it('looks where the profile can work when the task names no place', () => {
		const c = withReach(task(null), home);
		expect(c).toMatchObject({ countries: ['NL'], remoteAnywhere: true, remoteAbroad: false });
		expect(describeCriteria(c)).toBe('every posting, in NL or remote worldwide, up to 25');
	});

	it('leaves the places of a task alone', () => {
		expect(withReach(task('Germany'), home)).toMatchObject({
			countries: ['DE'],
			remoteAnywhere: false
		});
	});

	it('takes remote jobs for other countries when the preferences ask for them', () => {
		const c = withReach(task('Germany, remote'), { ...home, remoteAbroad: true });
		expect(describeCriteria(c)).toBe('every posting, in DE or remote anywhere, up to 25');
	});

	it('searches everywhere for a profile that says nowhere', () => {
		const nowhere = { countries: [], remoteAbroad: false };
		expect(withReach(task(null), nowhere).countries).toEqual([]);
	});
});

describe('postingToJobData', () => {
	const posting = {
		title: 'Senior Full Stack Engineer',
		company_name: 'Acme',
		location_text: 'Amsterdam | Remote - EU',
		city: 'Amsterdam',
		country_code: 'NL',
		work_location: 'remote',
		employment_type: 'permanent',
		hours_commitment: 'fulltime',
		experience_level: 'senior',
		salary_min: 70000,
		salary_max: 90000,
		salary_currency: 'EUR',
		salary_period: 'year',
		content_text: 'We build things.\n\n- Python\n- React',
		source_url: 'https://acme.recruitee.com/o/senior-full-stack',
		published_at: new Date('2026-11-01T00:00:00Z'),
		first_seen_at: new Date('2026-11-12T00:00:00Z')
	};

	it("prefers the provider's typed fields and takes skills from the model", () => {
		const data = postingToJobData(posting, {
			title: 'Full Stack Engineer',
			suggested_title: null,
			job_description: 'Model description',
			company_description: 'Acme makes things.',
			company: 'ACME B.V.',
			job_poster: null,
			date_posted: new Date('2026-10-01T00:00:00Z'),
			closes_on: null,
			location: 'Utrecht',
			remote: 'Hybrid',
			experience_levels: ['Mid level'],
			job_type: 'Contract',
			salary_min: 1,
			salary_max: 2,
			salary_currency: 'USD',
			salary_period: 'hour',
			salary_duration_weeks: null,
			skills_required: ['Python', 'React'],
			skills_preferred: ['Svelte'],
			responsibilities: ['Build things'],
			soft_skills: ['Curiosity'],
			status: 'hiring',
			source_url: null,
			source_html_stripped: '',
			ai_chat_extraction: 77
		});
		expect(data.title).toBe('Senior Full Stack Engineer');
		expect(data.company).toBe('Acme');
		expect(data.job_poster).toBe('Acme');
		expect(data.date_posted?.toISOString()).toBe('2026-11-01T00:00:00.000Z');
		expect(data.location).toBe('Amsterdam | Remote - EU');
		expect(data.remote).toBe('Remote');
		expect(data.job_type).toBe('Full-time');
		expect(data.experience_levels).toEqual(['Senior']);
		expect(data.salary_min).toBe(70000);
		expect(data.salary_currency).toBe('EUR');
		expect(data.job_description).toBe('Model description');
		expect(data.company_description).toBe('Acme makes things.');
		expect(data.skills_required).toEqual(['Python', 'React']);
		expect(data.soft_skills).toEqual(['Curiosity']);
		expect(data.ai_chat_extraction).toBe(77);
		expect(data.source_html_stripped).toBe(posting.content_text);
	});

	it.each([
		['fulltime', 'contract', ['full_time', 'contract']],
		['parttime', 'permanent', ['part_time']],
		[null, 'contract', ['contract']],
		['fulltime', null, ['full_time']],
		[null, null, null]
	])('stores the hours and the kind of contract: %s, %s', (hours, employment, stored) => {
		const { job_type } = postingToJobData(
			{ ...posting, hours_commitment: hours, employment_type: employment },
			null
		);
		expect(normalizeJobType(job_type)).toEqual(stored);
	});

	it('stands on the posting alone when the model gave nothing', () => {
		const data = postingToJobData(
			{
				...posting,
				salary_min: null,
				salary_max: null,
				experience_level: null,
				work_location: null
			},
			null
		);
		expect(data.job_description).toBe(posting.content_text);
		expect(data.skills_required).toBeNull();
		expect(data.salary_min).toBeNull();
		expect(data.experience_levels).toBeNull();
		expect(data.remote).toBeNull();
		expect(data.status).toBe('hiring');
	});
});

describe('withPreferences', () => {
	const criteria = feedCriteriaFrom({
		search_term: null,
		search_location: null,
		search_filters: null,
		max_jobs: null
	});

	it('reads the match settings as a feed knows them', () => {
		expect(
			withPreferences(criteria, {
				work_location: ['Remote', 'Hybrid'],
				job_types: ['Full-time', 'Contract', 'Freelance'],
				experience_levels: ['Senior', 'Lead']
			}).preferences
		).toEqual({
			workLocations: ['remote', 'hybrid'],
			hoursCommitments: ['fulltime'],
			employmentTypes: ['contract', 'temporary'],
			experienceLevels: ['senior', 'lead']
		});
	});
});

describe('loosened', () => {
	const steps = (search_filters: Record<string, string | string[]>) =>
		loosened(
			feedCriteriaFrom({ search_term: 'x', search_location: null, search_filters, max_jobs: null })
		);

	it('drops the date limit first, then the level and job type too', () => {
		const found = steps({
			time_posted: 'week',
			experience_level: ['lead'],
			employment_type: ['contract'],
			work_location: ['remote']
		});
		expect(found.map((step) => step.without)).toEqual([
			'date limit',
			'date limit, level, and job type'
		]);
		expect(found[0].criteria).toMatchObject({ sinceDays: null, experienceLevels: ['lead'] });
		expect(found[1].criteria).toMatchObject({
			terms: 'x',
			workLocations: ['remote'],
			experienceLevels: [],
			employmentTypes: []
		});
	});

	it('has nothing to drop without filters like those', () => {
		expect(steps({ work_location: ['remote'] })).toEqual([]);
		expect(steps({ experience_level: ['lead'] }).map((step) => step.without)).toEqual(['level']);
	});
});
