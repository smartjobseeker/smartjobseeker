import { fetchBoardJson } from '../http.js';
import { postingPlaces } from '../geo.js';
import { htmlToText } from '../html-text.js';
import {
	clip,
	countryCodeFrom,
	employmentTypeFrom,
	hoursCommitmentFrom,
	toDate,
	withoutText,
	workLocationFrom
} from '../normalize.js';
import type { AtsFetcher, AtsPosting, FetchResult } from '../types.js';

/**
 * Lever Postings API: `api.lever.co/v0/postings/<slug>?mode=json`, a bare array.
 * The text is split over `opening`, `description`, `lists[]` (a heading plus
 * HTML each) and `additional`; the full posting is the four in that order.
 * Typed: `country` (ISO), `workplaceType`, and `categories.commitment` as the
 * company's own words. No company name in the payload; the slug stands in.
 */
export interface LeverPosting {
	id: string;
	text: string;
	hostedUrl: string;
	applyUrl?: string | null;
	country?: string | null;
	workplaceType?: string | null;
	createdAt?: number | null;
	categories?: {
		commitment?: string | null;
		department?: string | null;
		location?: string | null;
		team?: string | null;
		allLocations?: string[] | null;
	} | null;
	opening?: string | null;
	description?: string | null;
	lists?: { text: string; content: string }[] | null;
	additional?: string | null;
}

const TEXT_KEYS = [
	'opening',
	'openingPlain',
	'description',
	'descriptionPlain',
	'descriptionBody',
	'descriptionBodyPlain',
	'lists',
	'additional',
	'additionalPlain'
] as const;

export function leverHtml(p: LeverPosting): string {
	const lists = (p.lists ?? []).map((l) => `<h3>${l.text}</h3>${l.content ?? ''}`).join('');
	return [p.opening, p.description, lists, p.additional].filter(Boolean).join('');
}

export function parseLever(body: LeverPosting[], slug: string): AtsPosting[] {
	return (body ?? []).map((p) => {
		const html = leverHtml(p);
		const commitment = p.categories?.commitment ?? null;
		const locationText = clip(p.categories?.location ?? null, 512);
		const { countryCode, countryCodes } = postingPlaces(countryCodeFrom(p.country), [
			locationText,
			...(p.categories?.allLocations ?? [])
		]);
		return {
			externalId: p.id,
			title: p.text,
			companyName: slug,
			locationText,
			city: null,
			countryCode,
			countryCodes,
			locations: [{ text: locationText, city: null, countryCode }],
			workLocation: workLocationFrom(p.workplaceType),
			employmentType: employmentTypeFrom(commitment),
			hoursCommitment: hoursCommitmentFrom(commitment),
			experienceLevel: null,
			hoursMin: null,
			hoursMax: null,
			salaryMin: null,
			salaryMax: null,
			salaryCurrency: null,
			salaryPeriod: null,
			department: clip(p.categories?.team ?? p.categories?.department ?? null, 255),
			contentText: htmlToText(html),
			applyUrl: p.applyUrl ?? null,
			sourceUrl: p.hostedUrl,
			publishedAt: toDate(p.createdAt),
			providerUpdatedAt: null,
			raw: withoutText(p as unknown as Record<string, unknown>, TEXT_KEYS)
		};
	});
}

export const lever: AtsFetcher = {
	provider: 'lever',
	boardUrl: (slug) => `https://api.lever.co/v0/postings/${encodeURIComponent(slug)}?mode=json`,
	careersUrl: (slug) => `https://jobs.lever.co/${encodeURIComponent(slug)}`,
	async fetchBoard(slug): Promise<FetchResult> {
		const res = await fetchBoardJson<LeverPosting[]>('lever', slug, this.boardUrl(slug));
		if (res.status === 'gone') return res;
		return { status: 'ok', postings: parseLever(res.body, slug), companyName: null };
	}
};
