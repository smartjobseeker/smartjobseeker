/**
 * Are two imported jobs the same posting?
 *
 * Asked by the import before it writes a job (`upsert-job.ts`), and by the
 * pass that folds the copies already stored into one (`merge-copies.ts`).
 *
 * Until 2026-12-27 the import compared title, poster, location and posted date
 * and nothing else, which was wrong both ways:
 *
 * - **Too strict on the date.** Indeed and Glassdoor rarely show one, so the
 *   import fills in today, and the next day's run did not know its own job
 *   again. LinkedIn says "2 months ago", which is read as another date every
 *   day. On dev, 1,545 stored jobs from those three were about 240 postings.
 * - **Too loose on the company**, which it did not look at. The poster of a
 *   posting off a board is usually the board, so two companies looking for a
 *   "Senior Software Engineer" on one day shared a row: the second replaced
 *   the first one's text and kept its URL.
 *
 * So the date is left out, and the board's own id, the company and the text
 * decide. The id alone is not enough, because a row the old rule overwrote
 * carries the id of the job that was there before. The text separates them
 * without a close call: measured on those 1,545 rows, two readings of one
 * posting under differently spelled companies ("Acme NL", "Acme Netherlands
 * Holding") shared over 80% of their word triples, and two companies'
 * postings under one id 2% or less.
 *
 * Any other site's posting is known by its address, when that ends in a number
 * or key of its own (since 2026-12-28). Until then such a site had only title
 * and company to go by, and one that names no company got a copy a day.
 *
 * The text is the model's own summary, and it words one page differently every
 * time. So a posting put up twice, under two numbers, is told by the pages
 * themselves (since 2026-12-30). Measured on Impactpool, where a UN body does
 * that all the time: the summaries of such a pair share 20 to 75% of their word
 * triples, the pages 95 to 100%. Two consultancies under one title, each about
 * another law, shared 94%, so what lies just under the line stays two jobs.
 */
import { normalizeJobUrl } from '#lib/server/job/normalize-url.ts';
import { duplicateKey } from '#lib/server/jobs/held-duplicate.ts';

export interface PostingIdentity {
	source_url: string | null;
	title: string | null;
	company: string | null;
	office_location: string | null;
	job_description: string | null;
	/** What else the site knows it by, as `postingKey` gives it. */
	other_posting_keys?: string[] | null;
	/** The page it was read from. */
	source_html_stripped?: string | null;
}

/** Enough of the text in common to be one posting, when the id or the day agrees too. */
const SAME_TEXT = 0.6;
/** So little in common that it is another posting, whatever else agrees. */
const OTHER_TEXT = 0.1;
/** What it takes without an id in common: a repost, or a board whose URLs carry none. */
const SAME_TEXT_OTHER_ID = 0.8;
/** The same for two whole pages, of the longer one: menus and all, so nearly everything. */
const SAME_PAGE = 0.97;

/**
 * The boards' own domains, written out: `indeed.<anything>` would take the word
 * of whoever registered the rest. One that is missing costs only the id.
 */
const DOMAINS = {
	linkedin: ['linkedin.com'],
	indeed: ['indeed.com', 'indeed.co.uk', 'indeed.nl', 'indeed.de', 'indeed.fr', 'indeed.ca'],
	glassdoor: [
		'com',
		'nl',
		'co.uk',
		'ie',
		'de',
		'at',
		'ch',
		'fr',
		'be',
		'es',
		'it',
		'ca',
		'com.au',
		'co.nz',
		'co.in',
		'sg',
		'com.hk',
		'com.br',
		'com.mx',
		'com.ar'
	].map((tld) => `glassdoor.${tld}`)
};

/**
 * The id the board itself gives a posting, read off its URL, as `indeed:<id>`.
 * Null for a site not known here, whose jobs are recognised by the rest.
 *
 * The rest of such a URL is about the visit (`tk`, `guid`, `cs`, `pos`,
 * `referralSearchId`) and differs on every run, which is why comparing whole
 * URLs finds nothing.
 */
export function postingId(url: string | null | undefined): string | null {
	if (!url) return null;
	let parsed: URL;
	try {
		parsed = new URL(url);
	} catch {
		return null;
	}
	if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') return null;
	const host = parsed.hostname.toLowerCase();
	const on = (site: keyof typeof DOMAINS) =>
		DOMAINS[site].some((domain) => host === domain || host.endsWith(`.${domain}`));
	const param = (name: string, shape: RegExp) => {
		const value = parsed.searchParams.get(name);
		return value && shape.test(value) ? value.toLowerCase() : null;
	};

	if (on('indeed')) {
		// `vjk` is the posting open beside a list of results.
		const id = param('jk', /^[0-9a-f]{8,}$/i) ?? param('vjk', /^[0-9a-f]{8,}$/i);
		return id && `indeed:${id}`;
	}
	if (on('glassdoor')) {
		const id = param('jl', /^\d{6,}$/) ?? param('jobListingId', /^\d{6,}$/);
		return id && `glassdoor:${id}`;
	}
	if (on('linkedin')) {
		// /jobs/view/123 or /jobs/view/some-title-at-company-123
		const viewed = parsed.pathname.match(/^\/jobs\/view\/(?:[^/]*-)?(\d{6,})\/?$/)?.[1];
		const id = viewed ?? param('currentJobId', /^\d{6,}$/);
		return id && `linkedin:${id}`;
	}
	return null;
}

/**
 * The address of a posting on a site `postingId` does not know, when it ends in
 * a number or a key of the site's own: `/jobs/3266`, `/jobs/4746866-producer`,
 * `/job/Some-Title_~0211`. Null for any other, a list of jobs above all: what a
 * run reads beside a list has the list's address, whichever job it is. So a
 * number between words (`/jobs/in-10115-berlin`) and a year beside them
 * (`/vacatures-2026`) are no key.
 */
export function postingAddress(url: string | null | undefined): string | null {
	if (!url || postingId(url)) return null;
	let parsed: URL;
	try {
		parsed = new URL(normalizeJobUrl(url));
	} catch {
		return null;
	}
	if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') return null;
	// `#job-3` is the place in one run's list, not a posting.
	if (parsed.hash) return null;
	return ownKey(parsed) ? parsed.toString() : null;
}

/** The number or key an address ends in, or null. One at each end counts as both. */
function ownKey({ pathname }: URL): string | null {
	const name = pathname.split('/').filter(Boolean).at(-1) ?? '';
	const uuid = name.match(/[0-9a-f]{8}-[0-9a-f]{4}-(?:[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})?/i);
	if (uuid) return uuid[0].toLowerCase();
	const parts = name
		.replace(/\.[a-z]{2,5}$/i, '')
		.split(/[-_~]+/)
		.filter(Boolean);
	const keys = [parts[0], parts.at(-1)].filter(
		(part) => /\d{4,}/.test(part ?? '') && !(parts.length > 1 && /^(?:19|20)\d\d$/.test(part ?? ''))
	);
	return [...new Set(keys)].join('-').toLowerCase() || null;
}

/**
 * What tells a posting from the others on its site, whatever else its address
 * says: `indeed:<id>`, or the site with its own number. So `/jobs/4746866`,
 * `/en/jobs/4746866` and `/jobs/4746866-producer` are one. Null when the address
 * has no such number.
 */
export function postingKey(url: string | null | undefined): string | null {
	const address = postingAddress(url);
	if (!address) return postingId(url);
	const parsed = new URL(address);
	return `${parsed.hostname.replace(/^www\./, '')}/${ownKey(parsed)}`;
}

/** The board's own id for a posting, or else its address. */
const keyOf = (job: Pick<PostingIdentity, 'source_url'>) =>
	postingId(job.source_url) ?? postingAddress(job.source_url);

type Addressed = Pick<PostingIdentity, 'source_url' | 'other_posting_keys'>;

/** Every key the site is known to have given a posting. */
export const postingKeys = (job: Addressed): string[] => [
	...new Set(
		[postingKey(job.source_url), ...(job.other_posting_keys ?? [])].filter((k) => k !== null)
	)
];

/** Both carry one id of the board's: the one `postingId` reads, or else one address. */
export function sharesId(a: Addressed, b: Addressed): boolean {
	const key = keyOf(a);
	if (key !== null && key === keyOf(b)) return true;
	if (!a.other_posting_keys?.length && !b.other_posting_keys?.length) return false;
	const known = postingKeys(b);
	return postingKeys(a).some((k) => known.includes(k));
}

/** `duplicateKey` without the invisible characters some boards put inside a name. */
const nameKey = (value: string | null) =>
	duplicateKey(value?.replace(/[\u200b-\u200d\ufeff]/g, ''));

function wordTriples(text: string | null): Set<string> {
	const words = (text ?? '').toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? [];
	const triples = new Set<string>();
	for (let i = 0; i + 2 < words.length; i++) triples.add(words.slice(i, i + 3).join(' '));
	return triples;
}

/**
 * How much of the shorter text is in the longer one, 0 to 1, or null when
 * either has too few words to say. Of the shorter one, because a page is
 * sometimes read before all of it has loaded.
 */
export function textOverlap(a: string | null, b: string | null): number | null {
	const [x, y] = [wordTriples(a), wordTriples(b)];
	const [small, large] = x.size <= y.size ? [x, y] : [y, x];
	if (small.size < 10) return null;
	let shared = 0;
	for (const triple of small) if (large.has(triple)) shared++;
	return shared / small.size;
}

/** Whether two pages say the same, but for a word here and there. */
export function samePage(
	a: Pick<PostingIdentity, 'source_html_stripped'>,
	b: Pick<PostingIdentity, 'source_html_stripped'>
): boolean {
	if (!a.source_html_stripped || !b.source_html_stripped) return false;
	const [x, y] = [a, b].map((job) =>
		wordTriples(job.source_html_stripped!.replace(/<[^<>]*>/g, ' '))
	);
	const larger = Math.max(x.size, y.size);
	if (Math.min(x.size, y.size) < larger * SAME_PAGE) return false;
	let shared = 0;
	for (const triple of x) if (y.has(triple)) shared++;
	return larger > 0 && shared / larger >= SAME_PAGE;
}

/** A text too short to compare, or to match on: a page read before it had loaded. */
export const isStub = (text: string | null) => wordTriples(text).size < 10;

/** Far shorter than the other: a page half loaded, or the same one summed up. */
export const muchShorter = (text: string | null, other: string | null) =>
	(text?.length ?? 0) < (other?.length ?? 0) * 0.6;

/**
 * Both name a place, and not the same one. "Utrecht" and "3528 Utrecht" are one
 * place read twice, so a name that holds the whole of the other is no difference.
 */
export function namesAnotherPlace(
	a: Pick<PostingIdentity, 'office_location'>,
	b: Pick<PostingIdentity, 'office_location'>
): boolean {
	const [x, y] = [a, b].map((job) => new Set(nameKey(job.office_location).split(' ')));
	if (x.has('') || y.has('')) return false;
	const [small, large] = x.size <= y.size ? [x, y] : [y, x];
	return [...small].some((word) => !large.has(word));
}

function sameTitleAndCompany(a: PostingIdentity, b: PostingIdentity): boolean {
	const [title, company] = [nameKey(a.title), nameKey(a.company)];
	return !!title && !!company && title === nameKey(b.title) && company === nameKey(b.company);
}

/** One title, and neither names a company: a site that shows its own name only. */
function sameTitleNoCompany(a: PostingIdentity, b: PostingIdentity): boolean {
	const title = nameKey(a.title);
	return !!title && title === nameKey(b.title) && !nameKey(a.company) && !nameKey(b.company);
}

/**
 * The same posting, whatever day either was read.
 *
 * With one id: when title and company agree, or when the text does (a company
 * retitles its posting, and a board names the employer one day and the agency
 * the next). Where no company is named, the title will do unless the texts are
 * plainly two.
 *
 * Without: only for the same title at the same company with nearly the same
 * text or page, and never when both name a place and the places differ. An opening
 * per city is an opening each.
 */
export function isSamePosting(a: PostingIdentity, b: PostingIdentity): boolean {
	const overlap = textOverlap(a.job_description, b.job_description);
	if (sharesId(a, b)) {
		return (
			sameTitleAndCompany(a, b) ||
			(overlap ?? 0) >= SAME_TEXT ||
			(sameTitleNoCompany(a, b) && (overlap === null || overlap >= OTHER_TEXT))
		);
	}
	if (namesAnotherPlace(a, b)) return false;
	if (!sameTitleAndCompany(a, b) || overlap === null) return false;
	// Two pages that failed to load say the same as well, so not on that alone.
	return overlap >= SAME_TEXT_OTHER_ID || (overlap >= OTHER_TEXT && samePage(a, b));
}

/**
 * Whether two jobs that already agree on title, poster, place and posted date
 * are nonetheless two postings: the check the old rule lacked. Says no unless
 * something speaks against them, since those four agreeing is a good sign.
 */
export function isOtherPosting(a: PostingIdentity, b: PostingIdentity): boolean {
	if (isSamePosting(a, b)) return false;
	const overlap = textOverlap(a.job_description, b.job_description);
	if (overlap !== null && overlap >= SAME_TEXT) return false;
	if (overlap !== null && overlap < OTHER_TEXT) return true;
	const [idA, idB] = [keyOf(a), keyOf(b)];
	if (idA && idB && idA !== idB) return true;
	const [companyA, companyB] = [nameKey(a.company), nameKey(b.company)];
	return !!companyA && !!companyB && companyA !== companyB;
}
