import { describe, expect, it } from 'vitest';
import {
	isOtherPosting,
	isSamePosting,
	namesAnotherPlace,
	postingAddress,
	postingId,
	postingKey,
	textOverlap,
	type PostingIdentity
} from '../same-posting';
import { groupCopies, type StoredCopy } from '../merge-copies';

const words = (from: string, n = 60) =>
	Array.from({ length: n }, (_, i) => `${from}${i}`).join(' ');
const INDEED = (jk: string, tk = 'a') =>
	`https://nl.indeed.com/viewjob?jk=${jk}&tk=${tk}&from=serp`;

function job(over: Partial<PostingIdentity> = {}): PostingIdentity {
	return {
		source_url: INDEED('cccccccccccccccc'),
		title: 'Full Stack Developer',
		company: 'Acme',
		office_location: 'Utrecht',
		job_description: words('acme'),
		...over
	};
}

describe('postingId', () => {
	it.each([
		[
			'https://nl.indeed.com/viewjob?jk=cccccccccccccccc&tk=1ka97&from=serp',
			'indeed:cccccccccccccccc'
		],
		['https://www.indeed.co.uk/jobs?q=dev&vjk=CCCCcccccccccccc', 'indeed:cccccccccccccccc'],
		[
			'https://www.glassdoor.nl/job-listing/x-JV_KO0,50.htm?jl=1010000000001&cs=1_4e',
			'glassdoor:1010000000001'
		],
		[
			'https://www.linkedin.com/jobs/search-results/?currentJobId=4400000001&keywords=x',
			'linkedin:4400000001'
		],
		['https://www.linkedin.com/jobs/view/4400000002', 'linkedin:4400000002'],
		[
			'https://www.linkedin.com/jobs/view/founding-engineer-at-acme-4450312345/',
			'linkedin:4450312345'
		]
	])('reads the id off %s', (url, id) => expect(postingId(url)).toBe(id));

	it.each([
		['https://www.linkedin.com/jobs/search-results/?keywords=x'],
		['https://notindeed.com/viewjob?jk=cccccccccccccccc'],
		['https://indeed.com.example.org/viewjob?jk=cccccccccccccccc'],
		['https://indeed.xyz/viewjob?jk=cccccccccccccccc'],
		['ftp://www.indeed.com/viewjob?jk=cccccccccccccccc'],
		['https://example.com/jobs/123'],
		['not a url'],
		[null]
	])('has none for %s', (url) => expect(postingId(url)).toBeNull());
});

describe('postingAddress', () => {
	it.each([
		['https://jobs.example.com/jobs/3266/', 'https://jobs.example.com/jobs/3266'],
		[
			'https://example.com/jobs/4746866-video-producer?utm_source=x',
			'https://example.com/jobs/4746866-video-producer'
		],
		[
			'https://example.com/acme/34e9f726-4461-4ef7-9724-a0aba8c72a76',
			'https://example.com/acme/34e9f726-4461-4ef7-9724-a0aba8c72a76'
		],
		[
			'https://example.com/jobs/producer-4746866.html',
			'https://example.com/jobs/producer-4746866.html'
		],
		['https://example.com/jobs/2026', 'https://example.com/jobs/2026']
	])('is the address of %s', (url, address) => expect(postingAddress(url)).toBe(address));

	it.each([
		['https://example.com/jobs'],
		['https://example.com/jobs?page=1002&salary=50000'],
		['https://example.com/2026/jobs'],
		['https://example.com/vacatures-2026'],
		['https://example.com/jobs/in-10115-berlin'],
		['https://example.com/jobs/3266#job-1'],
		// A board whose own id counts, and not the address.
		['https://www.linkedin.com/jobs/view/4400000002'],
		['ftp://example.com/jobs/3266'],
		['not a url'],
		[null]
	])('has none for %s', (url) => expect(postingAddress(url)).toBeNull());
});

describe('postingKey', () => {
	it.each([
		['https://example.com/jobs/4746866', 'example.com/4746866'],
		['https://www.example.com/en/jobs/4746866-video-producer?from=list', 'example.com/4746866'],
		['https://example.com/jobs/Video-Producer_~4746866/', 'example.com/4746866'],
		[
			'https://example.com/34E9F726-4461-4ef7-9724-a0aba8c72a76-producer',
			'example.com/34e9f726-4461-4ef7-9724-a0aba8c72a76'
		],
		// Which of two is the posting's own can't be told: a postcode, a date.
		['https://example.com/jobs/4746866-producer-10115', 'example.com/4746866-10115'],
		['https://www.linkedin.com/jobs/view/4400000002', 'linkedin:4400000002'],
		['https://example.com/jobs/producer', null],
		[null, null]
	])('reads the number off %s', (url, key) => expect(postingKey(url)).toBe(key));
});

describe('textOverlap', () => {
	it('compares the shorter text, so half a page is the same page', () => {
		expect(textOverlap(words('a', 100), words('a', 40))).toBe(1);
		expect(textOverlap(words('a'), words('b'))).toBe(0);
	});
	it('has no answer for a text of a few words', () => {
		expect(textOverlap('A job.', 'A job.')).toBeNull();
		expect(textOverlap(null, words('a'))).toBeNull();
	});
});

describe('isSamePosting', () => {
	it('knows a posting again on another visit, whatever the rest of the URL says', () => {
		expect(isSamePosting(job(), job({ source_url: INDEED('cccccccccccccccc', 'b') }))).toBe(true);
	});
	it('knows it retitled, and under another spelling of the company', () => {
		expect(isSamePosting(job(), job({ title: 'Full Stack Developer (Remote)' }))).toBe(true);
		expect(isSamePosting(job(), job({ company: 'Acme Holding' }))).toBe(true);
	});
	it('does not take an id for it when the company and the text are another one', () => {
		expect(isSamePosting(job(), job({ company: 'Globex', job_description: words('globex') }))).toBe(
			false
		);
	});
	it('knows a repost under a new id by its text', () => {
		const repost = job({ source_url: INDEED('aaaaaaaaaaaaaaaa') });
		expect(isSamePosting(job(), repost)).toBe(true);
		expect(isSamePosting(job(), { ...repost, job_description: words('other') })).toBe(false);
	});
	it('keeps an opening per city apart', () => {
		const other = job({ source_url: INDEED('aaaaaaaaaaaaaaaa'), office_location: 'Den Haag' });
		expect(isSamePosting(job(), other)).toBe(false);
		expect(isSamePosting(job(), { ...other, office_location: null })).toBe(true);
	});
	it('knows a posting by its address on a site that names no company', () => {
		const nameless = job({
			source_url: 'https://jobs.example.com/jobs/3266',
			company: null,
			job_description: words('acme')
		});
		expect(isSamePosting(nameless, { ...nameless })).toBe(true);
		expect(isSamePosting(nameless, { ...nameless, title: 'Developer' })).toBe(true);
		// A page read before it had loaded.
		expect(isSamePosting(nameless, { ...nameless, job_description: null })).toBe(true);
		expect(isSamePosting(nameless, { ...nameless, job_description: words('other') })).toBe(false);
		expect(
			isSamePosting(nameless, { ...nameless, source_url: 'https://jobs.example.com/jobs/3265' })
		).toBe(false);
	});
	it('does not take the address of a list for a posting', () => {
		const beside = job({ source_url: 'https://example.com/jobs', company: null });
		expect(isSamePosting(beside, { ...beside })).toBe(false);
	});
	it('sees through invisible characters in a name', () => {
		expect(isSamePosting(job(), job({ company: 'Ac\u200bme', job_description: null }))).toBe(true);
	});
});

describe('a posting put up twice', () => {
	const words = (from: string, n: number) =>
		Array.from({ length: n }, (_, i) => `${from}${i}`).join(' ');
	const page = (own: string) => `<main><p>${words('page', 1000)}</p><p>${own}</p></main>`;
	const listed = (number: number, over = {}) => ({
		source_url: `https://board.example.com/jobs/${number}`,
		title: 'Country Consultant',
		company: 'Acme',
		office_location: null,
		// The model's wording of one page: a third of it is the same.
		job_description: `${words('page', 20)} ${words(`wording${number}x`, 40)}`,
		source_html_stripped: page(words(`footer${number}x`, 5)),
		...over
	});
	const first = listed(1255605);

	it('is known by its page, whatever the summaries say', () => {
		expect(isSamePosting(first, listed(1255587))).toBe(true);
	});

	it('is two when a part of the page is about something else', () => {
		const other = page(words('another', 60));
		expect(isSamePosting(first, listed(1255587, { source_html_stripped: other }))).toBe(false);
	});

	it('is two when the title, the company or the place is another one', () => {
		const here = { ...first, office_location: 'Havana' };
		expect(isSamePosting(here, listed(1255587, { office_location: 'Panama' }))).toBe(false);
		expect(isSamePosting(first, listed(1255587, { title: 'Consultant' }))).toBe(false);
		expect(isSamePosting(first, listed(1255587, { company: 'Globex' }))).toBe(false);
	});

	it('does not go by two pages that did not load', () => {
		const blank = { job_description: null, source_html_stripped: '<p>Just a moment</p>' };
		expect(isSamePosting({ ...first, ...blank }, listed(1255587, blank))).toBe(false);
	});

	it('is known by a number it had before', () => {
		const known = { ...first, other_posting_keys: ['board.example.com/1255587'] };
		const again = listed(1255587, { job_description: null, source_html_stripped: null });
		expect(isSamePosting(known, again)).toBe(true);
		expect(isSamePosting(first, again)).toBe(false);
	});
});

describe('namesAnotherPlace', () => {
	const at = (office_location: string | null) => ({ office_location });
	it.each([
		['Utrecht', 'Den Haag', true],
		['Utrecht', '3528 Utrecht', false],
		['Utrecht', 'Utrecht (Remote)', false],
		['Utrecht', null, false],
		['Utrecht', '', false]
	])('%s and %s: %s', (a, b, other) => {
		expect(namesAnotherPlace(at(a), at(b))).toBe(other);
		expect(namesAnotherPlace(at(b), at(a))).toBe(other);
	});
});

describe('isOtherPosting', () => {
	it('tells two companies with the same title on the same day apart', () => {
		const globex = job({
			source_url: INDEED('aaaaaaaaaaaaaaaa'),
			company: 'Globex',
			job_description: words('globex')
		});
		expect(isOtherPosting(job(), globex)).toBe(true);
		expect(isOtherPosting(job(), { ...globex, source_url: null })).toBe(true);
	});
	it('tells them apart by the text alone, when no company or id does', () => {
		const other = job({ source_url: null, company: null, job_description: words('globex') });
		expect(isOtherPosting(job(), other)).toBe(true);
	});
	it('tells them apart by their addresses on a site that names no company', () => {
		const at = (id: number, text: string) =>
			job({
				source_url: `https://jobs.example.com/jobs/${id}`,
				company: null,
				office_location: null,
				job_description: `${words('about us', 40)} ${text}`
			});
		expect(isOtherPosting(at(3266, words('first')), at(3265, words('second')))).toBe(true);
		expect(isOtherPosting(at(3266, words('first')), at(3266, words('second')))).toBe(false);
	});
	it('has nothing against a row with no company and no id', () => {
		expect(
			isOtherPosting(job(), job({ source_url: null, company: null, job_description: null }))
		).toBe(false);
	});
});

describe('groupCopies', () => {
	const copy = (id: number, over: Partial<StoredCopy> = {}): StoredCopy => ({
		...job(),
		id,
		job_platform_id: 1,
		platform: 'Indeed',
		date_posted: `2026-12-${String(id).padStart(2, '0')}`,
		holders: '1',
		applied: false,
		marked: false,
		status: 'hiring',
		last_scraped: `2026-12-${String(id).padStart(2, '0')} 06:00:00`,
		has_skills: true,
		states: {
			closing: false,
			pay: false,
			place: true,
			arrangement: false,
			types: false,
			levels: false
		},
		...over
	});

	it('keeps the oldest, or the one marked, or before both the one applied to', () => {
		const kept = (...jobs: StoredCopy[]) => groupCopies(jobs).map((g) => g.keep.id);
		expect(kept(copy(1), copy(2), copy(3))).toEqual([1]);
		expect(kept(copy(1), copy(2, { marked: true }), copy(3))).toEqual([2]);
		expect(kept(copy(1), copy(2, { marked: true }), copy(3, { applied: true }))).toEqual([3]);
	});

	it('gives the one that stays the first date', () => {
		const [group] = groupCopies([copy(1), copy(2), copy(3, { applied: true })]);
		expect(group.date_posted).toBe('2026-12-01');
		expect(group.drop.map((c) => c.id)).toEqual([1, 2]);
	});

	it('leaves the job written over another one out of that one, and gives it its own URL back', () => {
		const theirs = { company: 'Globex', job_description: words('globex') };
		const groups = groupCopies([
			copy(1),
			copy(2, theirs), // Globex's job on Acme's URL
			copy(3),
			copy(4, { ...theirs, source_url: INDEED('bbbbbbbbbbbbbbbb') }),
			copy(5, { ...theirs, source_url: INDEED('bbbbbbbbbbbbbbbb') })
		]);
		expect(groups.map((g) => [g.keep.id, g.drop.map((c) => c.id)])).toEqual([
			[1, [3]],
			[2, [4, 5]]
		]);
		expect(groups[1].source_url).toBe(INDEED('bbbbbbbbbbbbbbbb'));
	});

	it('keeps the openings in two cities apart when a copy names no city', () => {
		const at = (jk: string, office_location: string | null) => ({
			source_url: INDEED(jk),
			office_location
		});
		const groups = groupCopies([
			copy(1, at('aaaaaaaaaaaaaaaa', 'Utrecht')),
			copy(2, at('aaaaaaaaaaaaaaaa', null)),
			copy(3, at('bbbbbbbbbbbbbbbb', 'Den Haag')),
			copy(4, at('bbbbbbbbbbbbbbbb', null))
		]);
		expect(groups.map((g) => [g.keep.id, g.drop.map((c) => c.id)])).toEqual([
			[1, [2]],
			[3, [4]]
		]);
	});

	it('does not go by an id across two boards', () => {
		const other = { job_platform_id: 2, job_description: words('elsewhere') };
		expect(groupCopies([copy(1), copy(2, other)])).toEqual([]);
	});

	it('takes the text of the newest full copy when its own is a stub or far shorter', () => {
		const from = (...jobs: StoredCopy[]) => {
			const [group] = groupCopies(jobs);
			return [group.keep.id, group.text_from?.id ?? null, group.skills_from?.id ?? null];
		};
		const stub = { job_description: 'Loading', has_skills: false };
		const half = { job_description: words('acme', 25) };
		expect(from(copy(1, stub), copy(2), copy(3), copy(4, stub))).toEqual([1, 3, 3]);
		expect(from(copy(1, half), copy(2))).toEqual([1, 2, 2]);
		expect(from(copy(1), copy(2, half))).toEqual([1, null, null]);
		// Only the skills are missing: the text stays.
		expect(from(copy(1, { has_skills: false }), copy(2))).toEqual([1, null, 2]);
		// Its own skills stay when the better text came without any.
		expect(from(copy(1, half), copy(2, { has_skills: false }))).toEqual([1, 2, null]);
		// The record of what they applied to, unless there is none.
		expect(from(copy(1, { ...half, applied: true }), copy(2))).toEqual([1, null, null]);
		expect(from(copy(1, { ...stub, applied: true }), copy(2))).toEqual([1, 2, 2]);
	});

	it('has the status of the newest read, and the pay and closing date it last stated', () => {
		const states = { ...copy(1).states, pay: true, closing: true };
		const jobs = (over: Partial<StoredCopy>) => [
			copy(1, { states, ...over }),
			copy(2, { states }),
			copy(3, { status: 'closed' })
		];
		const [group] = groupCopies(jobs({}));
		expect(group.status).toBe('closed');
		expect(group.facts_from).toMatchObject({ pay: { id: 2 }, closing: { id: 2 } });
		const [applied] = groupCopies(jobs({ applied: true }));
		expect(applied.status).toBe('closed');
		expect(applied.facts_from).toEqual({});
	});

	it('folds the copies of a posting that names no company, by its address', () => {
		const nameless = { source_url: 'https://jobs.example.com/jobs/3266', company: null };
		const next = { ...nameless, source_url: 'https://jobs.example.com/jobs/3265' };
		const groups = groupCopies([
			copy(1, nameless),
			copy(2, next),
			copy(3, { ...nameless, title: 'Full Stack Developer (Utrecht)' }),
			copy(4, nameless)
		]);
		expect(groups.map((g) => [g.keep.id, g.drop.map((c) => c.id)])).toEqual([[1, [3, 4]]]);
	});

	it('never folds across who holds them', () => {
		expect(groupCopies([copy(1), copy(2, { holders: '1,2' })])).toEqual([]);
	});
});
