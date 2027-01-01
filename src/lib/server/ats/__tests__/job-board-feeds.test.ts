/** Himalayas and Jobicy: reading their jobs, walking their pages, asking what closed. */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { himalayas, parseHimalayas } from '../providers/himalayas.js';
import { jobicy, parseJobicy } from '../providers/jobicy.js';

const NOW = new Date('2026-12-31T12:00:00Z');
const unix = (iso: string) => Date.parse(iso) / 1000;

const himalayasJob = (over = {}) => ({
	title: 'Backend Engineer',
	companyName: 'Acme',
	employmentType: 'Full Time',
	minSalary: 60000,
	maxSalary: 80000,
	salaryPeriod: 'annual',
	currency: 'EUR',
	seniority: ['Senior'],
	locationRestrictions: ['Netherlands', 'Germany'],
	parentCategories: ['Engineering'],
	description: '<p>We build with <b>Python</b>.</p>',
	excerpt: 'We build',
	pubDate: unix('2026-12-31T09:00:00Z'),
	expiryDate: unix('2027-03-01T00:00:00Z'),
	applicationLink: 'https://himalayas.app/companies/acme/jobs/backend-engineer?utm_source=api',
	guid: 'https://himalayas.app/companies/acme/jobs/backend-engineer',
	...over
});

const jobicyJob = (over = {}) => ({
	id: 123,
	url: 'https://jobicy.com/jobs/123-backend-engineer',
	jobTitle: 'Backend Engineer, R&amp;D',
	companyName: 'Acme',
	jobIndustry: ['Engineering'],
	jobType: ['Part-Time'],
	jobGeo: 'Canada,  USA',
	jobLevel: 'Director',
	jobDescription: '<p>We build with Python.</p>',
	pubDate: '2026-12-31T07:55:14+00:00',
	expiryDate: '2027-01-30T23:59:59+00:00',
	salaryMin: 24,
	salaryMax: 24,
	salaryCurrency: 'USD',
	salaryPeriod: 'hourly',
	...over
});

/** What the site answers, in order. */
let answers: { status?: number; body?: unknown }[];
let asked: string[];

beforeEach(() => {
	vi.useFakeTimers({ now: NOW, toFake: ['Date'] });
	// The pauses between requests, without the waiting.
	vi.stubGlobal('setTimeout', (go: () => void) => queueMicrotask(go));
	answers = [];
	asked = [];
	vi.stubGlobal('fetch', async (url: string) => {
		asked.push(url);
		const { status = 200, body = {} } = answers.shift() ?? { status: 500 };
		return new Response(JSON.stringify(body), { status });
	});
});
afterEach(() => {
	vi.useRealTimers();
	vi.unstubAllGlobals();
});

describe('himalayas', () => {
	it('reads a job, with the link its terms ask for', () => {
		const [p] = parseHimalayas([himalayasJob()], NOW);
		expect(p).toMatchObject({
			externalId: 'acme/jobs/backend-engineer',
			workLocation: 'remote',
			employmentType: 'permanent',
			hoursCommitment: 'fulltime',
			experienceLevel: 'senior',
			countryCodes: ['NL', 'DE'],
			salaryMin: 60000,
			salaryPeriod: 'year',
			contentText: 'We build with Python.',
			sourceUrl: 'https://himalayas.app/companies/acme/jobs/backend-engineer?utm_source=api',
			raw: { expires_at: '2027-03-01T00:00:00.000Z' }
		});
		expect(p.raw).not.toHaveProperty('description');
	});

	it('leaves open what the job leaves open', () => {
		const [p] = parseHimalayas(
			[
				himalayasJob({
					locationRestrictions: [],
					seniority: ['Mid-level', 'Senior'],
					salaryPeriod: 'fortnightly'
				})
			],
			NOW
		);
		expect(p).toMatchObject({
			locationText: 'Worldwide',
			countryCodes: [],
			experienceLevel: null,
			salaryMin: null,
			salaryCurrency: null
		});
	});

	it('leaves out an expired job', () => {
		expect(
			parseHimalayas([himalayasJob({ expiryDate: unix('2026-12-30T00:00:00Z') })], NOW)
		).toEqual([]);
	});

	it('reads pages until the jobs are two days old, and closes nothing by absence', async () => {
		answers = [
			{ body: { jobs: [himalayasJob()], nextCursor: 'a b' } },
			{
				body: {
					jobs: [
						himalayasJob({
							guid: 'https://himalayas.app/companies/acme/jobs/old',
							pubDate: unix('2026-12-29T11:00:00Z')
						})
					],
					nextCursor: 'more'
				}
			}
		];
		const res = await himalayas.fetchBoard('himalayas');
		expect(asked).toHaveLength(2);
		expect(asked[1]).toContain('cursor=a%20b');
		if (res.status !== 'ok') throw new Error(res.status);
		expect(res.postings).toHaveLength(2);
		expect(res.listsSince!.getTime()).toBeGreaterThanOrEqual(NOW.getTime());
	});

	it.each([429, 500, 404])('keeps what it read when a later page answers %i', async (status) => {
		vi.spyOn(console, 'warn').mockImplementation(() => undefined);
		answers = [{ body: { jobs: [himalayasJob()], nextCursor: 'a' } }, { status }];
		const res = await himalayas.fetchBoard('himalayas');
		expect(res.status === 'ok' && res.postings).toHaveLength(1);
	});

	it('does not take a 404 for a board that is gone', async () => {
		answers = [{ status: 404 }];
		await expect(himalayas.fetchBoard('himalayas')).rejects.toThrow('404');
	});

	it('keeps the answers it had when the line drops', async () => {
		answers = [{ status: 410 }];
		const answer = globalThis.fetch;
		vi.stubGlobal('fetch', (url: string) =>
			answers.length ? answer(url) : Promise.reject(new TypeError('fetch failed'))
		);
		await expect(himalayas.checkPostings!(['a', 'b'])).resolves.toEqual({
			open: [],
			closed: ['a']
		});
		await expect(himalayas.checkPostings!(['b'])).rejects.toThrow('fetch failed');
	});

	it('leaves out a date it cannot read', () => {
		const [p] = parseHimalayas([himalayasJob({ pubDate: 9e15, expiryDate: 9e15 })], NOW);
		expect(p).toMatchObject({ publishedAt: null, raw: { expires_at: null } });
	});

	it('takes only a 410 for closed', async () => {
		answers = [{}, { status: 410 }, { status: 404 }];
		await expect(himalayas.checkPostings!(['a', 'b', 'c'])).resolves.toEqual({
			open: ['a'],
			closed: ['b']
		});
	});
});

describe('jobicy', () => {
	it('reads a job, without its level', () => {
		const [p] = parseJobicy([jobicyJob()], NOW);
		expect(p).toMatchObject({
			externalId: '123',
			title: 'Backend Engineer, R&D',
			countryCodes: ['CA', 'US'],
			hoursCommitment: 'parttime',
			experienceLevel: null,
			salaryMin: 24,
			salaryPeriod: 'hour',
			sourceUrl: 'https://jobicy.com/jobs/123-backend-engineer'
		});
	});

	it('follows the pages to the end', async () => {
		answers = [
			{ body: { jobs: [jobicyJob()], nextCursor: 'next' } },
			{ body: { jobs: [jobicyJob({ id: 124 })], nextCursor: null } }
		];
		const res = await jobicy.fetchBoard('jobicy');
		expect(res.status === 'ok' && res.postings.map((p) => p.externalId)).toEqual(['123', '124']);
	});

	it.each([429, 500, 404])('keeps what it read when a later page answers %i', async (status) => {
		vi.spyOn(console, 'warn').mockImplementation(() => undefined);
		answers = [{ body: { jobs: [jobicyJob()], nextCursor: 'next' } }, { status }];
		const res = await jobicy.fetchBoard('jobicy');
		expect(res.status === 'ok' && res.postings).toHaveLength(1);
	});

	it('does not take a 404 for a board that is gone', async () => {
		answers = [{ status: 404 }];
		await expect(jobicy.fetchBoard('jobicy')).rejects.toThrow('404');
	});

	it('keeps the answers it had when a later batch fails', async () => {
		answers = [{ body: { jobs: [{ id: 2, status: 'closed' }] } }, { status: 500 }];
		const ids = Array.from({ length: 101 }, (_, i) => String(i + 1));
		await expect(jobicy.checkPostings!(ids)).resolves.toEqual({ open: [], closed: ['2'] });
	});

	it('asks for 100 at a time, and leaves an unknown one alone', async () => {
		answers = [
			{
				body: {
					jobs: [
						{ id: 1, status: 'active' },
						{ id: 2, status: 'closed' },
						{ id: 3, status: 'unknown' }
					]
				}
			},
			{ body: { jobs: [] } }
		];
		const ids = Array.from({ length: 101 }, (_, i) => String(i + 1));
		await expect(jobicy.checkPostings!(ids)).resolves.toEqual({ open: ['1'], closed: ['2'] });
		expect(asked).toHaveLength(2);
	});
});
