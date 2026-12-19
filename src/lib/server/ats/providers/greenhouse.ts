import { fetchBoardJson } from '../http.js';
import { decodeEntities, htmlToText } from '../html-text.js';
import { postingPlaces } from '../geo.js';
import { clip, countryCodeFrom, toDate, withoutText, workLocationFrom } from '../normalize.js';
import type { AtsFetcher, AtsPosting, FetchResult, WorkLocation } from '../types.js';

/**
 * Greenhouse Job Board API: `boards-api.greenhouse.io/v1/boards/<slug>/jobs?content=true`.
 * The richest provider in boards and the thinnest in typed fields: location is
 * free text, remote and seniority exist only in `metadata` when the company
 * fills it, and salary almost never. `content` is entity-escaped HTML; the
 * country comes out of the location text (`geo.ts`) since the offices' own
 * `location` is null almost everywhere.
 * Also carries `ai_disclaimer` / `ai_opt_out_request_url`, the employer's
 * statement on AI in applications; kept in `raw`, used nowhere yet.
 */
export interface GreenhouseJob {
	id: number;
	title: string;
	absolute_url: string;
	company_name?: string | null;
	location?: { name?: string | null } | null;
	offices?: { name?: string | null; location?: string | null }[] | null;
	departments?: { name: string }[] | null;
	metadata?: { name?: string | null; value?: unknown }[] | null;
	first_published?: string | null;
	updated_at?: string | null;
	content?: string | null;
}

const TEXT_KEYS = ['content'] as const;

/**
 * Where the job is worked: the location text first, then what the metadata
 * says.
 *
 * Only a field's value speaks, never its name. The names and values used to be
 * read as one string, and a field called `Remote` made the posting remote
 * whatever it held: `Remote: false`, `Remote Worker: false` and
 * `Job Location Type (Hybrid, onsite, remote): Onsite` all did, 9,193 of the
 * 10,923 open postings on dev that were remote by metadata alone (2026-11-15).
 * The one case where the name decides is a flag that is set, `Remote?: true`.
 *
 * And only a label speaks, not prose: companies also keep whole sections of
 * the posting in metadata (`Job Description`, `How about you`), and one
 * "hybrid cloud" or "remote support for our offices" in there set the mode.
 */
const LABEL_MAX = 100;
const isLabel = (v: unknown): v is string | boolean =>
	typeof v === 'boolean' || (typeof v === 'string' && v.length <= LABEL_MAX && !v.includes('\n'));

export function greenhouseWorkLocation(
	locationText: string | null,
	metadata: NonNullable<GreenhouseJob['metadata']>
): WorkLocation | null {
	const fromLocation = workLocationFrom(locationText);
	if (fromLocation) return fromLocation;
	for (const m of metadata) {
		const labels = (Array.isArray(m.value) ? m.value : [m.value]).filter(isLabel);
		if (!labels.length) continue;
		const value = labels.join(' ').trim().toLowerCase();
		if (value === 'true' || value === 'yes') {
			const named = workLocationFrom(m.name);
			if (named) return named;
			continue;
		}
		if (value === 'false' || value === 'no') continue;
		const stated = workLocationFrom(value);
		if (stated) return stated;
	}
	return null;
}

export function parseGreenhouse(body: { jobs: GreenhouseJob[] }, slug: string): AtsPosting[] {
	return (body.jobs ?? []).map((j) => {
		const html = j.content ? decodeEntities(j.content) : null;
		const metadata = (j.metadata ?? []).filter((m) => m?.name);
		const locationText = j.location?.name ?? null;
		// The office names only when the location names no place: they are the
		// company's offices, and a job's text says where it is worked.
		const typed = countryCodeFrom(j.offices?.[0]?.location ?? null);
		const fromText = postingPlaces(typed, [locationText]);
		const { countryCode, countryCodes } = fromText.countryCodes.length
			? fromText
			: postingPlaces(
					typed,
					(j.offices ?? []).map((o) => o.name)
				);
		return {
			externalId: String(j.id),
			title: j.title,
			companyName: j.company_name ?? slug,
			locationText: clip(locationText, 512),
			city: null,
			countryCode,
			countryCodes,
			locations: [{ text: clip(locationText, 512), city: null, countryCode }],
			workLocation: greenhouseWorkLocation(locationText, metadata),
			employmentType: null,
			hoursCommitment: null,
			experienceLevel: null,
			hoursMin: null,
			hoursMax: null,
			salaryMin: null,
			salaryMax: null,
			salaryCurrency: null,
			salaryPeriod: null,
			department: clip(j.departments?.[0]?.name ?? null, 255),
			contentText: htmlToText(html),
			applyUrl: j.absolute_url,
			sourceUrl: j.absolute_url,
			publishedAt: toDate(j.first_published),
			providerUpdatedAt: toDate(j.updated_at),
			raw: withoutText(j as unknown as Record<string, unknown>, TEXT_KEYS)
		};
	});
}

export const greenhouse: AtsFetcher = {
	provider: 'greenhouse',
	boardUrl: (slug) =>
		`https://boards-api.greenhouse.io/v1/boards/${encodeURIComponent(slug)}/jobs?content=true`,
	careersUrl: (slug) => `https://boards.greenhouse.io/${encodeURIComponent(slug)}`,
	async fetchBoard(slug): Promise<FetchResult> {
		const res = await fetchBoardJson<{ jobs: GreenhouseJob[] }>(
			'greenhouse',
			slug,
			this.boardUrl(slug)
		);
		if (res.status === 'gone') return res;
		const postings = parseGreenhouse(res.body, slug);
		return { status: 'ok', postings, companyName: res.body.jobs?.[0]?.company_name ?? null };
	}
};
