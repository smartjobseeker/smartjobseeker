import { fetchBoardJson } from '../http.js';
import { postingPlaces } from '../geo.js';
import { htmlToText } from '../html-text.js';
import { clip, toDate, toInt, withoutText } from '../normalize.js';
import type { AtsFetcher, AtsPosting, FetchResult } from '../types.js';

/**
 * Remote OK's public API: `remoteok.com/api`, an array whose first element is
 * the terms (`legal`) and the rest its newest postings, about a hundred. Not
 * an ATS but a whole job board, so it is one board (slug `remoteok`) and the
 * company is per posting. Its browser search could not be driven: the box is a
 * typeahead over tags and companies (run 2001569, planning/ATS-FEEDS.md "Job
 * boards with their own feed").
 *
 * The terms: link back to the posting's URL on Remote OK, followed, and name
 * Remote OK as the source. A promoted posting keeps that URL as its
 * `source_url`, which the job page links (no nofollow), next to the platform
 * name. No logo: it is a registered trademark.
 *
 * The list is a window, not the board: a posting older than the oldest one
 * listed has dropped out of it, not closed, so `listsSince` tells the sweep to
 * close only postings inside the window.
 *
 * Every posting is remote; `location` is where the hire has to be, when it
 * says anything. Salaries are yearly USD, and 0 means none. Some text arrives
 * as UTF-8 read as Latin-1 ("MÃ¼nchen"), which `fixMojibake` undoes.
 */
export interface RemoteOkPosting {
	id?: string | number;
	slug?: string;
	epoch?: string | number;
	date?: string;
	company?: string | null;
	position?: string;
	tags?: string[] | null;
	description?: string | null;
	location?: string | null;
	apply_url?: string | null;
	salary_min?: string | number | null;
	salary_max?: string | number | null;
	url?: string;
	legal?: string;
}

const TEXT_KEYS = ['description'] as const;

/** Below or above this a yearly USD salary is a typo or another currency (21; 114,000,000). */
const SALARY_FLOOR = 5_000;
const SALARY_CEILING = 1_000_000;

/** "MÃ¼nchen" back to "München": UTF-8 bytes that were read as Latin-1. */
export function fixMojibake(s: string): string;
export function fixMojibake(s: string | null | undefined): string | null;
export function fixMojibake(s: string | null | undefined): string | null {
	if (!s || !/[ÃÂ][\u0080-¿]/.test(s)) return s ?? null;
	// Only a string that is all Latin-1 can be its own bytes again.
	if (![...s].every((c) => c.charCodeAt(0) <= 0xff)) return s;
	const fixed = Buffer.from(s, 'latin1').toString('utf8');
	return fixed.includes('�') ? s : fixed;
}

function salary(x: unknown): number | null {
	const n = toInt(x);
	return n !== null && n >= SALARY_FLOOR && n <= SALARY_CEILING ? n : null;
}

export function parseRemoteOk(body: RemoteOkPosting[]): AtsPosting[] {
	return (body ?? [])
		.filter((p) => p.id != null && p.position && p.url)
		.map((p) => {
			const locationText = clip(fixMojibake(p.location?.trim() || null), 512);
			const { countryCode, countryCodes } = postingPlaces(null, [locationText]);
			let salaryMin = salary(p.salary_min);
			let salaryMax = salary(p.salary_max);
			if (salaryMin === null || salaryMax === null) salaryMin = salaryMax = salaryMin ?? salaryMax;
			const hasSalary = salaryMin !== null;
			const title = fixMojibake(p.position!).trim();
			return {
				externalId: String(p.id),
				title,
				companyName: clip(fixMojibake(p.company?.trim() || null), 255),
				locationText,
				city: null,
				countryCode,
				countryCodes,
				locations: [{ text: locationText, city: null, countryCode }],
				workLocation: 'remote',
				employmentType: null,
				hoursCommitment: null,
				// No seniority field, and a title misleads ("Account Executive" is sales).
				experienceLevel: null,
				hoursMin: null,
				hoursMax: null,
				salaryMin,
				salaryMax,
				salaryCurrency: hasSalary ? 'USD' : null,
				salaryPeriod: hasSalary ? 'year' : null,
				department: null,
				contentText: htmlToText(fixMojibake(p.description ?? '')),
				applyUrl: p.apply_url ?? p.url!,
				sourceUrl: p.url!,
				publishedAt: toDate(p.date) ?? (p.epoch ? toDate(Number(p.epoch) * 1000) : null),
				providerUpdatedAt: null,
				raw: withoutText(p as unknown as Record<string, unknown>, TEXT_KEYS)
			} satisfies AtsPosting;
		});
}

/** The oldest posting in the window; null when there is none. */
export function oldestPublished(postings: AtsPosting[]): Date | null {
	let oldest: Date | null = null;
	for (const p of postings) {
		if (p.publishedAt && (!oldest || p.publishedAt < oldest)) oldest = p.publishedAt;
	}
	return oldest;
}

export const remoteok: AtsFetcher = {
	provider: 'remoteok',
	boardUrl: () => 'https://remoteok.com/api',
	careersUrl: () => 'https://remoteok.com/',
	async fetchBoard(slug): Promise<FetchResult> {
		const res = await fetchBoardJson<RemoteOkPosting[]>('remoteok', slug, this.boardUrl(slug));
		if (res.status === 'gone') return res;
		const postings = parseRemoteOk(res.body);
		return {
			status: 'ok',
			postings,
			companyName: 'Remote OK',
			// An empty window would close nothing anyway; leave it to the next sweep.
			listsSince: oldestPublished(postings) ?? new Date()
		};
	}
};
