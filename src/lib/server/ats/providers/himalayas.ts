import { fetchBoardJson } from '../http.js';
import { postingPlaces } from '../geo.js';
import { htmlToText } from '../html-text.js';
import {
	clip,
	employmentTypeFrom,
	experienceLevelFrom,
	hoursCommitmentFrom,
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
 * Himalayas, a job board for remote work, by its public API
 * (himalayas.app/docs/remote-jobs-api). Read as one board (slug `himalayas`)
 * with the company per posting, like Remote OK. 9 in 10 of a sample were not in
 * the corpus yet (2026-12-31).
 *
 * It holds some 123,000 jobs at 20 a page, so a sweep reads only what changed
 * lately: the list is newest first by the time a job was last updated, about
 * 2,000 a day. The rest of the corpus builds up over the nights.
 *
 * Absence from the list says nothing. A job that is updated during the walk
 * moves to the front and is missed, so the sweep closes nothing by it. What
 * closed is asked per job (`checkPostings`), which costs a request each: before
 * a job is imported, and every night for those somebody has.
 *
 * The terms (himalayas.app/terms, API clause, read 2026-12-31): name Himalayas
 * as the source with a visible link, send every Apply through the API's
 * `applicationLink`, and drop jobs that expired. So that link is `sourceUrl`,
 * which the job page shows next to the platform name.
 */
export interface HimalayasJob {
	title?: string;
	companyName?: string | null;
	employmentType?: string | null;
	minSalary?: number | null;
	maxSalary?: number | null;
	salaryPeriod?: string | null;
	currency?: string | null;
	seniority?: string[] | null;
	/** Country names; empty is anywhere. */
	locationRestrictions?: string[] | null;
	parentCategories?: string[] | null;
	description?: string | null;
	/** Unix seconds, of the last update. */
	pubDate?: number | null;
	expiryDate?: number | null;
	applicationLink?: string | null;
	guid?: string;
	[key: string]: unknown;
}

interface HimalayasPage {
	jobs?: HimalayasJob[];
	nextCursor?: string | null;
}

const ORIGIN = 'https://himalayas.app';
const TEXT_KEYS = ['description', 'excerpt'] as const;
/** Two nights' worth, so a sweep that starts late leaves no gap. */
const WINDOW_MS = 48 * 60 * 60 * 1000;
/** Some 200 pages hold the window; past this something else is going on. */
const MAX_PAGES = 400;
/** 60 requests a minute is the one limit it names. */
const REQUEST_GAP_MS = 1100;

const PERIODS: Record<string, string> = {
	hourly: 'hour',
	weekly: 'week',
	monthly: 'month',
	annual: 'year'
};

const pause = () => new Promise((r) => setTimeout(r, REQUEST_GAP_MS));
const fromUnix = (s: number | null | undefined) => {
	const date = new Date((s || NaN) * 1000);
	return Number.isNaN(date.getTime()) ? null : date;
};

/** `https://himalayas.app/companies/acme/jobs/engineer` as `acme/jobs/engineer`. */
function idOf(guid: string): string {
	return new URL(guid, ORIGIN).pathname.replace(/^\/companies\//, '');
}

export function parseHimalayas(jobs: HimalayasJob[], now = new Date()): AtsPosting[] {
	return jobs.flatMap((job) => {
		const expiresAt = fromUnix(job.expiryDate);
		if (!job.guid || !job.title || (expiresAt && expiresAt < now)) return [];
		const places = job.locationRestrictions ?? [];
		const { countryCode, countryCodes } = postingPlaces(null, places);
		const locationText = clip(places.join('; ') || 'Worldwide', 512);
		const levels = [...new Set((job.seniority ?? []).map(experienceLevelFrom))];
		const period = PERIODS[job.salaryPeriod ?? ''] ?? null;
		// An amount per two weeks has no word of ours.
		const salaryMin = period ? toInt(job.minSalary || null) : null;
		const salaryMax = period ? toInt(job.maxSalary || null) : null;
		const hasSalary = salaryMin !== null || salaryMax !== null;
		const link = job.applicationLink || job.guid;
		return [
			{
				externalId: idOf(job.guid),
				title: job.title.trim(),
				companyName: clip(job.companyName?.trim() || null, 255),
				locationText,
				city: null,
				countryCode,
				countryCodes,
				locations: [{ text: locationText, city: null, countryCode }],
				workLocation: 'remote',
				employmentType: employmentTypeFrom(job.employmentType),
				hoursCommitment: hoursCommitmentFrom(job.employmentType),
				// One column for one level: a job open to several is left to the text.
				experienceLevel: levels.length === 1 ? levels[0] : null,
				hoursMin: null,
				hoursMax: null,
				salaryMin: salaryMin ?? salaryMax,
				salaryMax: salaryMax ?? salaryMin,
				salaryCurrency: hasSalary ? (job.currency ?? null) : null,
				salaryPeriod: hasSalary ? period : null,
				department: clip(job.parentCategories?.[0] ?? null, 255),
				contentText: htmlToText(job.description ?? ''),
				applyUrl: link,
				sourceUrl: link,
				publishedAt: fromUnix(job.pubDate),
				providerUpdatedAt: fromUnix(job.pubDate),
				raw: {
					...withoutText(job, TEXT_KEYS),
					expires_at: expiresAt?.toISOString() ?? null
				}
			} satisfies AtsPosting
		];
	});
}

export const himalayas: AtsFetcher = {
	provider: 'himalayas',
	boardUrl: () => `${ORIGIN}/jobs/api`,
	careersUrl: () => `${ORIGIN}/jobs`,
	async fetchBoard(slug): Promise<FetchResult> {
		const since = Date.now() - WINDOW_MS;
		const byId = new Map<string, AtsPosting>();
		let cursor: string | null = null;
		for (let page = 0; page < MAX_PAGES; page++) {
			if (page > 0) await pause();
			const query: string = cursor ? `&cursor=${encodeURIComponent(cursor)}` : '';
			let jobs: HimalayasJob[];
			try {
				const res = await fetchBoardJson<HimalayasPage>(
					'himalayas',
					slug,
					`${this.boardUrl(slug)}?limit=20${query}`
				);
				// The API's own address: one 404 is a hiccup, and `gone` ends a board for good.
				if (res.status === 'gone') throw new Error('himalayas: the list is gone (404)');
				jobs = res.body.jobs ?? [];
				cursor = res.body.nextCursor ?? null;
			} catch (err) {
				// Broke off halfway: what was read is good, and nothing is closed for
				// being left out.
				if (byId.size === 0) throw err;
				console.warn(`[ats] himalayas: stopped at page ${page + 1}:`, err);
				break;
			}
			for (const posting of parseHimalayas(jobs)) byId.set(posting.externalId, posting);
			const last = jobs.at(-1)?.pubDate;
			if (!cursor || !last || last * 1000 < since) break;
		}
		return {
			status: 'ok',
			postings: [...byId.values()],
			companyName: 'Himalayas',
			listsSince: new Date()
		};
	},
	nightlyChecks: { of: 'promoted', max: 300 },
	async checkPostings(externalIds): Promise<PostingCheck> {
		const found: PostingCheck = { open: [], closed: [] };
		for (const [i, id] of externalIds.entries()) {
			if (i > 0) await pause();
			try {
				const res = await fetchBoardJson(
					'himalayas',
					'himalayas',
					`${ORIGIN}/jobs/api/companies/${id}`
				);
				if (res.status === 'ok') found.open.push(id);
			} catch (err) {
				if (!(err instanceof AtsHttpError)) {
					// The answers so far still count; the next night asks about the rest.
					if (found.open.length + found.closed.length === 0) throw err;
					break;
				}
				if (err.status === 410) found.closed.push(id);
				else if (err.status === 429) break;
			}
		}
		return found;
	}
};
