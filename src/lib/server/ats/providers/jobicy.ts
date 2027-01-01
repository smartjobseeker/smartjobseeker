import { fetchBoardJson } from '../http.js';
import { postingPlaces } from '../geo.js';
import { htmlToText } from '../html-text.js';
import {
	clip,
	employmentTypeFrom,
	hoursCommitmentFrom,
	toDate,
	toInt,
	withoutText
} from '../normalize.js';
import {
	AtsHttpError,
	type AtsFetcher,
	type AtsPosting,
	type FetchResult,
	type PostingCheck
} from '../types.js';

/**
 * Jobicy, a job board for remote work, by its public API
 * (jobicy.com/jobs-rss-feed). Read as one board (slug `jobicy`) with the
 * company per posting, like Remote OK.
 *
 * The list holds what was published in the last seven days, some 1,700 jobs at
 * 100 a page. A job that is no longer in it "does not mean it has closed", so
 * the sweep closes nothing by it and asks for the status of the ones it holds,
 * 100 at a time (`checkPostings`).
 *
 * The terms (same page, read 2026-12-31): credit Jobicy, keep the links
 * pointing to its own job pages, drop closed jobs. Storing the jobs and scoring
 * them with a model are both allowed by name. At most one read an hour.
 *
 * `jobLevel` is not used: 36% of the jobs say "Director", an account executive
 * in Auburn among them (2026-12-31).
 */
export interface JobicyJob {
	id?: number;
	url?: string;
	jobTitle?: string;
	companyName?: string | null;
	jobIndustry?: string[] | null;
	jobType?: string[] | null;
	/** "USA", "Canada,  USA", "EMEA", "Anywhere". */
	jobGeo?: string | null;
	jobDescription?: string | null;
	pubDate?: string | null;
	expiryDate?: string | null;
	salaryMin?: number | null;
	salaryMax?: number | null;
	salaryCurrency?: string | null;
	salaryPeriod?: string | null;
	[key: string]: unknown;
}

interface JobicyPage {
	jobs?: JobicyJob[];
	nextCursor?: string | null;
}

const API = 'https://jobicy.com/api/jobs';
const TEXT_KEYS = ['jobDescription', 'jobExcerpt'] as const;
const MAX_PAGES = 60;
const REQUEST_GAP_MS = 1000;
/** The most ids one status request takes. */
const STATUS_BATCH = 100;

const PERIODS: Record<string, string> = {
	hourly: 'hour',
	weekly: 'week',
	monthly: 'month',
	yearly: 'year'
};

const pause = () => new Promise((r) => setTimeout(r, REQUEST_GAP_MS));

/** The title is plain text with HTML's escapes in it ("R&amp;D"). */
const plain = (s: string | null | undefined) => htmlToText(s ?? '').trim() || null;

export function parseJobicy(jobs: JobicyJob[], now = new Date()): AtsPosting[] {
	return jobs.flatMap((job) => {
		const title = plain(job.jobTitle);
		const expiresAt = toDate(job.expiryDate);
		if (!job.id || !job.url || !title || (expiresAt && expiresAt < now)) return [];
		const places = (job.jobGeo ?? '')
			.split(',')
			.map((s) => s.trim())
			.filter(Boolean);
		const { countryCode, countryCodes } = postingPlaces(null, places);
		const locationText = clip(places.join('; ') || null, 512);
		const type = job.jobType?.join(', ');
		const period = PERIODS[job.salaryPeriod ?? ''] ?? null;
		const salaryMin = period ? toInt(job.salaryMin || null) : null;
		const salaryMax = period ? toInt(job.salaryMax || null) : null;
		const hasSalary = salaryMin !== null || salaryMax !== null;
		return [
			{
				externalId: String(job.id),
				title,
				companyName: clip(plain(job.companyName), 255),
				locationText,
				city: null,
				countryCode,
				countryCodes,
				locations: [{ text: locationText, city: null, countryCode }],
				workLocation: 'remote',
				employmentType: employmentTypeFrom(type),
				hoursCommitment: hoursCommitmentFrom(type),
				experienceLevel: null,
				hoursMin: null,
				hoursMax: null,
				salaryMin: salaryMin ?? salaryMax,
				salaryMax: salaryMax ?? salaryMin,
				salaryCurrency: hasSalary ? (job.salaryCurrency ?? null) : null,
				salaryPeriod: hasSalary ? period : null,
				department: clip(plain(job.jobIndustry?.[0]), 255),
				contentText: htmlToText(job.jobDescription ?? ''),
				applyUrl: job.url,
				sourceUrl: job.url,
				publishedAt: toDate(job.pubDate),
				providerUpdatedAt: null,
				raw: {
					...withoutText(job, TEXT_KEYS),
					expires_at: expiresAt?.toISOString() ?? null
				}
			} satisfies AtsPosting
		];
	});
}

export const jobicy: AtsFetcher = {
	provider: 'jobicy',
	boardUrl: () => API,
	careersUrl: () => 'https://jobicy.com/jobs',
	async fetchBoard(slug): Promise<FetchResult> {
		const byId = new Map<string, AtsPosting>();
		let cursor: string | null = null;
		for (let page = 0; page < MAX_PAGES; page++) {
			if (page > 0) await pause();
			const query: string = cursor ? `&cursor=${encodeURIComponent(cursor)}` : '';
			let jobs: JobicyJob[];
			try {
				const res = await fetchBoardJson<JobicyPage>('jobicy', slug, `${API}?count=100${query}`);
				// The API's own address: one 404 is a hiccup, and `gone` ends a board for good.
				if (res.status === 'gone') throw new Error('jobicy: the list is gone (404)');
				jobs = res.body.jobs ?? [];
				cursor = res.body.nextCursor ?? null;
			} catch (err) {
				// Broke off halfway: what was read is good, and nothing is closed for
				// being left out.
				if (byId.size === 0) throw err;
				console.warn(`[ats] jobicy: stopped at page ${page + 1}:`, err);
				break;
			}
			for (const posting of parseJobicy(jobs)) byId.set(posting.externalId, posting);
			if (!cursor) break;
		}
		return {
			status: 'ok',
			postings: [...byId.values()],
			companyName: 'Jobicy',
			listsSince: new Date()
		};
	},
	nightlyChecks: { of: 'all', max: 10_000 },
	async checkPostings(externalIds): Promise<PostingCheck> {
		const found: PostingCheck = { open: [], closed: [] };
		for (let i = 0; i < externalIds.length; i += STATUS_BATCH) {
			if (i > 0) await pause();
			try {
				const ids = externalIds.slice(i, i + STATUS_BATCH).join(',');
				const res = await fetchBoardJson<{ jobs?: { id: number; status: string }[] }>(
					'jobicy',
					'jobicy',
					`${API}/status?ids=${ids}`
				);
				if (res.status === 'gone') break;
				// "unknown" is neither: Jobicy asks not to read it as closed.
				for (const { id, status } of res.body.jobs ?? []) {
					if (status === 'active') found.open.push(String(id));
					else if (status === 'closed') found.closed.push(String(id));
				}
			} catch (err) {
				if (err instanceof AtsHttpError && err.status === 429) break;
				// The answers so far still count; the next night asks about the rest.
				if (found.open.length + found.closed.length === 0) throw err;
				break;
			}
		}
		return found;
	}
};
