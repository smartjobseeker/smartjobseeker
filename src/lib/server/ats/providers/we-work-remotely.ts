import { loadHtml } from '../../html/load';
import { fetchBoardText } from '../http.js';
import { postingPlaces } from '../geo.js';
import { htmlToText } from '../html-text.js';
import { clip, employmentTypeFrom, hoursCommitmentFrom } from '../normalize.js';
import type { AtsFetcher, AtsPosting, FetchResult } from '../types.js';

/**
 * We Work Remotely's RSS feeds: a whole job board, read as one board (slug
 * `we-work-remotely`) with the company per posting, like Remote OK. The feeds
 * are published for readers and robots.txt allows them (planning/ATS-FEEDS.md,
 * "Job boards with their own feed").
 *
 * `remote-jobs.rss` holds only the newest 100, ten per category, but each
 * category's feed holds the whole category: the ten together listed 606 jobs
 * on 2026-11-14, every one of the newest 100 among them. So a fetch reads all
 * of them and is the whole board, and the sweep closes what it no longer
 * lists. The main feed is read too, for a category added after this list.
 *
 * Their page about the feeds lets anyone use them, with links back to We Work
 * Remotely (/remote-job-rss-feed, read 2026-12-31). The terms of their API are
 * stricter and rule out a job search service, so keep to the feeds. A promoted
 * posting keeps its WWR page as `source_url`, which the job page links next to
 * the platform name, as for Remote OK. No logo.
 *
 * Every job is remote. `region` says where the hire has to be ("USA Only",
 * "Anywhere in the World"), `country` lists countries with their flags, and
 * the flags carry the ISO code exactly, so those are read rather than names.
 * A posting says "Anywhere in the World" too when its company chose no region,
 * and then the flags are where the hire has to be: of 1,352 on 2027-01-01 260
 * had some, mostly one ("must live in Ireland").
 * `state` is left in `raw`: it matches neither the region nor the company's
 * headquarters ("Dublin" for a Hong Kong company, "Zug" for anywhere).
 */
export const WWR_FEEDS = [
	'remote-jobs.rss',
	'categories/remote-full-stack-programming-jobs.rss',
	'categories/remote-back-end-programming-jobs.rss',
	'categories/remote-front-end-programming-jobs.rss',
	'categories/remote-devops-sysadmin-jobs.rss',
	'categories/remote-design-jobs.rss',
	'categories/remote-product-jobs.rss',
	'categories/remote-customer-support-jobs.rss',
	'categories/remote-sales-and-marketing-jobs.rss',
	'categories/remote-management-and-finance-jobs.rss',
	'categories/all-other-remote-jobs.rss'
] as const;

const ORIGIN = 'https://weworkremotely.com';
const FEED_GAP_MS = 1000;

const ANYWHERE = 'Anywhere in the World';
/** What fits in `jobs.office_location`. More countries than that is close to anywhere. */
const MAX_LOCATION = 255;
const COUNTRY_LABELS = new Intl.DisplayNames(['en'], { type: 'region' });

/** "🇳🇱 Netherlands, 🇩🇪 Germany" to ['NL', 'DE']: a flag is two regional indicator letters. */
export function flagCountries(s: string | null | undefined): string[] {
	const codes: string[] = [];
	for (const m of (s ?? '').matchAll(/([\u{1F1E6}-\u{1F1FF}])([\u{1F1E6}-\u{1F1FF}])/gu)) {
		const code = String.fromCharCode(
			m[1].codePointAt(0)! - 0x1f1e6 + 65,
			m[2].codePointAt(0)! - 0x1f1e6 + 65
		);
		if (!codes.includes(code)) codes.push(code);
	}
	return codes;
}

/** An RSS date ("Fri, 13 Nov 2026 21:41:29 +0000"), which `toDate` would mangle. */
function rssDate(s: string | null): Date | null {
	const d = s ? new Date(s) : null;
	return d && !Number.isNaN(d.getTime()) ? d : null;
}

/** "Pavago: SEO Specialist" to its company and title; the title alone when there is no colon. */
function splitTitle(s: string): { company: string | null; title: string } {
	const i = s.indexOf(': ');
	return i > 0
		? { company: s.slice(0, i).trim(), title: s.slice(i + 2).trim() }
		: { company: null, title: s.trim() };
}

export function parseWeWorkRemotely(xml: string, now = new Date()): AtsPosting[] {
	const $ = loadHtml(xml, { xml: true });
	const postings: AtsPosting[] = [];
	$('item').each((_, el) => {
		const field = (name: string) => $(el).children(name).first().text().trim() || null;
		const link = field('link');
		const guid = field('guid') ?? link;
		const heading = field('title');
		if (!link || !guid || !heading) return;
		const expiresAt = rssDate(field('expires_at'));
		if (expiresAt && expiresAt < now) return;

		const { company, title } = splitTitle(heading);
		const region = field('region');
		const countryList = field('country');
		const flagged = flagCountries(countryList);
		const countryCodes = flagged.length ? flagged : postingPlaces(null, [region]).countryCodes;
		const countryCode = countryCodes[0] ?? null;
		const flagNames = flagged.map((code) => COUNTRY_LABELS.of(code)).join(', ');
		const locationText = clip(
			(region === ANYWHERE && flagNames.length <= MAX_LOCATION && flagNames) ||
				region ||
				countryList
					?.replace(/[\u{1F1E6}-\u{1F1FF}]/gu, '')
					.replace(/\s+/g, ' ')
					.trim() ||
				null,
			512
		);
		const type = field('type');
		const description = field('description');
		postings.push({
			// The posting's path is its id: the feed has no other.
			externalId: new URL(guid, ORIGIN).pathname.replace(/^\/remote-jobs\//, ''),
			title,
			companyName: clip(company, 255),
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
			salaryMin: null,
			salaryMax: null,
			salaryCurrency: null,
			salaryPeriod: null,
			department: clip(field('category'), 255),
			contentText: htmlToText(description ?? ''),
			applyUrl: link,
			sourceUrl: link,
			publishedAt: rssDate(field('pubDate')),
			providerUpdatedAt: null,
			raw: {
				region,
				country: countryList,
				state: field('state'),
				skills: field('skills'),
				category: field('category'),
				type,
				expires_at: field('expires_at'),
				logo: $(el).children('media\\:content').attr('url') ?? null
			}
		});
	});
	return postings;
}

export const weWorkRemotely: AtsFetcher = {
	provider: 'we-work-remotely',
	boardUrl: () => `${ORIGIN}/remote-jobs.rss`,
	careersUrl: () => `${ORIGIN}/`,
	async fetchBoard(slug): Promise<FetchResult> {
		const byId = new Map<string, AtsPosting>();
		for (const [i, feed] of WWR_FEEDS.entries()) {
			if (i > 0) await new Promise((r) => setTimeout(r, FEED_GAP_MS));
			const res = await fetchBoardText('we-work-remotely', slug, `${ORIGIN}/${feed}`);
			// One missing feed would close its whole category: fail the fetch instead.
			if (res.status === 'gone') throw new Error(`we-work-remotely: ${feed} is gone (404)`);
			for (const p of parseWeWorkRemotely(res.body)) byId.set(p.externalId, p);
		}
		const postings = [...byId.values()];
		return {
			status: 'ok',
			postings,
			companyName: 'We Work Remotely',
			// An empty read is a broken feed, not an empty board: close nothing.
			...(postings.length ? {} : { listsSince: new Date() })
		};
	}
};
