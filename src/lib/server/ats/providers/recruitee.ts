import { fetchBoardJson } from '../http.js';
import { postingPlaces } from '../geo.js';
import { htmlToText } from '../html-text.js';
import {
	clip,
	countryCodeFrom,
	employmentTypeFrom,
	experienceLevelFrom,
	hoursCommitmentFrom,
	toDate,
	toInt,
	withoutText,
	workLocationFromFlags
} from '../normalize.js';
import type { AtsFetcher, AtsPosting, FetchResult } from '../types.js';

/**
 * Recruitee careers API: `<slug>.recruitee.com/api/offers/`. The provider with
 * the most typed fields: `country_code`, the three workplace booleans, closed
 * vocabularies for employment type and experience, hours per week, and a
 * salary block on about half of NL postings. The text is `description` plus
 * `requirements`. `translations` repeats both per language and is dropped
 * from `raw`. Rate-limited per IP: 3 concurrent with a 0.5 s gap is what the
 * spike found survives. See planning/ATS-DIRECT-IMPORT.md for the measurements.
 */
export interface RecruiteeOffer {
	id: number;
	guid?: string | null;
	slug?: string | null;
	title: string;
	status?: string | null;
	company_name?: string | null;
	location?: string | null;
	city?: string | null;
	country_code?: string | null;
	remote?: boolean | null;
	hybrid?: boolean | null;
	on_site?: boolean | null;
	employment_type_code?: string | null;
	experience_code?: string | null;
	min_hours_per_week?: string | number | null;
	max_hours_per_week?: string | number | null;
	salary?: {
		min?: string | null;
		max?: string | null;
		currency?: string | null;
		period?: string | null;
	} | null;
	department?: string | null;
	careers_url: string;
	careers_apply_url?: string | null;
	published_at?: string | null;
	created_at?: string | null;
	description?: string | null;
	requirements?: string | null;
}

const TEXT_KEYS = [
	'description',
	'requirements',
	'translations',
	'open_questions',
	'dynamic_fields'
] as const;

export function parseRecruitee(body: { offers: RecruiteeOffer[] }, slug: string): AtsPosting[] {
	return (body.offers ?? [])
		.filter((o) => !o.status || o.status === 'published')
		.map((o) => {
			const html = [o.description, o.requirements].filter(Boolean).join('');
			const salaryMin = toInt(o.salary?.min);
			const salaryMax = toInt(o.salary?.max);
			const locationText = clip(o.location ?? null, 512);
			const city = clip(o.city ?? null, 255);
			// Recruitee's `country_code` is often the company's on a remote job
			// ("Remote job" at a Ukrainian agency); the text adds where it is open.
			const { countryCode, countryCodes } = postingPlaces(countryCodeFrom(o.country_code), [
				locationText
			]);
			return {
				externalId: String(o.id),
				title: o.title,
				companyName: o.company_name ?? slug,
				locationText,
				city,
				countryCode,
				countryCodes,
				locations: [{ text: locationText, city, countryCode }],
				workLocation: workLocationFromFlags({
					remote: o.remote,
					hybrid: o.hybrid,
					onSite: o.on_site
				}),
				employmentType: employmentTypeFrom(o.employment_type_code),
				hoursCommitment: hoursCommitmentFrom(o.employment_type_code),
				experienceLevel: experienceLevelFrom(o.experience_code),
				hoursMin: toInt(o.min_hours_per_week),
				hoursMax: toInt(o.max_hours_per_week),
				salaryMin,
				salaryMax,
				salaryCurrency:
					salaryMin != null || salaryMax != null ? (o.salary?.currency ?? null) : null,
				salaryPeriod: salaryMin != null || salaryMax != null ? (o.salary?.period ?? null) : null,
				department: clip(o.department ?? null, 255),
				contentText: htmlToText(html),
				applyUrl: o.careers_apply_url ?? null,
				sourceUrl: o.careers_url,
				publishedAt: toDate(o.published_at ?? o.created_at),
				providerUpdatedAt: null,
				raw: withoutText(o as unknown as Record<string, unknown>, TEXT_KEYS)
			};
		});
}

export const recruitee: AtsFetcher = {
	provider: 'recruitee',
	boardUrl: (slug) => `https://${encodeURIComponent(slug)}.recruitee.com/api/offers/`,
	careersUrl: (slug) => `https://${encodeURIComponent(slug)}.recruitee.com/`,
	async fetchBoard(slug): Promise<FetchResult> {
		const res = await fetchBoardJson<{ offers: RecruiteeOffer[] }>(
			'recruitee',
			slug,
			this.boardUrl(slug)
		);
		if (res.status === 'gone') return res;
		const postings = parseRecruitee(res.body, slug);
		return { status: 'ok', postings, companyName: res.body.offers?.[0]?.company_name ?? null };
	}
};
