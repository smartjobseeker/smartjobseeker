import { fetchBoardJson } from '../http.js';
import { postingPlaces } from '../geo.js';
import { htmlToText } from '../html-text.js';
import {
	clip,
	countryCodeFrom,
	employmentTypeFrom,
	hoursCommitmentFrom,
	toDate,
	toInt,
	withoutText,
	workLocationFrom
} from '../normalize.js';
import type { AtsFetcher, AtsPosting, FetchResult } from '../types.js';

/**
 * Ashby Job Posting API: `api.ashbyhq.com/posting-api/job-board/<slug>?includeCompensation=true`.
 * Typed `employmentType`, `isRemote` / `workplaceType`, a postal address with
 * the country as a name, and a compensation block when the company shows pay.
 * `isListed: false` postings are not on the public board and are skipped.
 */
export interface AshbyJob {
	id: string;
	title: string;
	jobUrl: string;
	applyUrl?: string | null;
	isListed?: boolean;
	isRemote?: boolean | null;
	workplaceType?: string | null;
	employmentType?: string | null;
	location?: string | null;
	address?: {
		postalAddress?: {
			addressCountry?: string | null;
			addressLocality?: string | null;
			addressRegion?: string | null;
		} | null;
	} | null;
	secondaryLocations?: { location?: string | null; address?: AshbyJob['address'] }[] | null;
	department?: string | null;
	team?: string | null;
	publishedAt?: string | null;
	descriptionHtml?: string | null;
	descriptionPlain?: string | null;
	compensation?: {
		compensationTierSummary?: string | null;
		summaryComponents?: {
			compensationType?: string | null;
			interval?: string | null;
			currencyCode?: string | null;
			minValue?: number | null;
			maxValue?: number | null;
		}[];
	} | null;
}

const TEXT_KEYS = ['descriptionHtml', 'descriptionPlain'] as const;

const INTERVAL: Record<string, string> = {
	'1 YEAR': 'year',
	'1 MONTH': 'month',
	'1 WEEK': 'week',
	'1 DAY': 'day',
	'1 HOUR': 'hour'
};

export function parseAshby(body: { jobs: AshbyJob[] }, slug: string): AtsPosting[] {
	return (body.jobs ?? [])
		.filter((j) => j.isListed !== false)
		.map((j) => {
			const html = j.descriptionHtml ?? null;
			const salary = (j.compensation?.summaryComponents ?? []).find(
				(c) => c.compensationType === 'Salary' && (c.minValue != null || c.maxValue != null)
			);
			const addr = j.address?.postalAddress;
			const locationText = clip(j.location ?? null, 512);
			const city = clip(addr?.addressLocality ?? null, 255);
			// The address is the office, often not where a remote job may be
			// worked ("Remote (Canada)" at an office in the US): both count.
			const primary = postingPlaces(countryCodeFrom(addr?.addressCountry ?? null), [locationText]);
			const countryCode = primary.countryCode;
			const places = [primary];
			const secondary = (j.secondaryLocations ?? []).map((l) => {
				const text = clip(l.location ?? null, 512);
				const at = postingPlaces(
					countryCodeFrom(l.address?.postalAddress?.addressCountry ?? null),
					[text]
				);
				places.push(at);
				return {
					text,
					city: clip(l.address?.postalAddress?.addressLocality ?? null, 255),
					countryCode: at.countryCode
				};
			});
			const locations = [{ text: locationText, city, countryCode }, ...secondary];
			return {
				externalId: j.id,
				title: j.title,
				companyName: slug,
				locationText,
				city,
				countryCode,
				countryCodes: [...new Set(places.flatMap((p) => p.countryCodes))],
				locations,
				workLocation: j.isRemote ? 'remote' : workLocationFrom(j.workplaceType),
				employmentType: employmentTypeFrom(j.employmentType),
				hoursCommitment: hoursCommitmentFrom(j.employmentType),
				experienceLevel: null,
				hoursMin: null,
				hoursMax: null,
				salaryMin: toInt(salary?.minValue),
				salaryMax: toInt(salary?.maxValue),
				salaryCurrency: salary?.currencyCode ?? null,
				salaryPeriod: salary?.interval
					? (INTERVAL[salary.interval] ?? salary.interval.toLowerCase())
					: null,
				department: clip(j.team ?? j.department ?? null, 255),
				contentText: html ? htmlToText(html) : (j.descriptionPlain ?? ''),
				applyUrl: j.applyUrl ?? null,
				sourceUrl: j.jobUrl,
				publishedAt: toDate(j.publishedAt),
				providerUpdatedAt: null,
				raw: withoutText(j as unknown as Record<string, unknown>, TEXT_KEYS)
			};
		});
}

export const ashby: AtsFetcher = {
	provider: 'ashby',
	boardUrl: (slug) =>
		`https://api.ashbyhq.com/posting-api/job-board/${encodeURIComponent(slug)}?includeCompensation=true`,
	careersUrl: (slug) => `https://jobs.ashbyhq.com/${encodeURIComponent(slug)}`,
	async fetchBoard(slug): Promise<FetchResult> {
		const res = await fetchBoardJson<{ jobs: AshbyJob[] }>('ashby', slug, this.boardUrl(slug));
		if (res.status === 'gone') return res;
		return { status: 'ok', postings: parseAshby(res.body, slug), companyName: null };
	}
};
