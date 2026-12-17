/**
 * The job postings a saved career page states as schema.org `JobPosting`
 * data, read without a model.
 *
 * Phase 3 of adding jobs by hand (sjs-ops planning/ADD-JOBS-BY-HAND.md).
 * Google for Jobs reads a `<script type="application/ld+json">` block on the
 * posting's page, so nearly every applicant tracking system writes one: the
 * title, the employer, the place, the closing date (`validThrough`), the pay
 * and the description, already in fields. A page saved from the browser, or
 * a JSON file of such objects, is read here into postings whose stated
 * fields are pinned (`given`), so no split call is needed and extraction
 * only has to find the skills.
 *
 * Only what the page states is used. A field it leaves out is left to
 * extraction, and a malformed block is skipped rather than guessed at.
 */

import * as cheerio from 'cheerio';
import { postingText, MAX_POSTINGS, type FoundPosting } from '#lib/found-postings.ts';

type Json = null | boolean | number | string | Json[] | { [key: string]: Json };
type Obj = { [key: string]: Json };

const isObj = (v: Json | undefined): v is Obj => !!v && typeof v === 'object' && !Array.isArray(v);
const list = (v: Json | undefined): Json[] => (v == null ? [] : Array.isArray(v) ? v : [v]);

function isJobPosting(v: Obj): boolean {
	return list(v['@type']).some((t) => typeof t === 'string' && /(^|[/:])JobPosting$/.test(t));
}

/** Every JobPosting in a parsed block: top level, in `@graph`, in a list, or one level down. */
function collect(v: Json | undefined, into: Obj[], depth = 0): void {
	if (depth > 6 || into.length > MAX_POSTINGS * 4) return;
	if (Array.isArray(v)) {
		for (const item of v) collect(item, into, depth + 1);
		return;
	}
	if (!isObj(v)) return;
	if (isJobPosting(v)) {
		into.push(v);
		return;
	}
	for (const key of ['@graph', 'itemListElement', 'item', 'mainEntity', 'hasPart']) {
		if (key in v) collect(v[key], into, depth + 1);
	}
}

/** A block's JSON, forgiving the HTML comments and CDATA some pages wrap it in. */
function parseBlock(raw: string): Json | undefined {
	const text = raw
		.trim()
		.replace(/^<!--|-->$/g, '')
		.replace(/^\/\/\s*<!\[CDATA\[|\/\/\s*\]\]>$/g, '')
		.trim();
	try {
		return JSON.parse(text) as Json;
	} catch {
		// A raw line break inside a string is the most common fault.
		try {
			return JSON.parse(text.replace(/[\r\n\t]+/g, ' ')) as Json;
		} catch {
			return undefined;
		}
	}
}

/** Text of an HTML fragment, with its paragraphs and list items on lines of their own. */
export function htmlToText(html: string): string {
	let source = html;
	// Some systems escape the description's HTML once more than JSON needs.
	if (!/<[a-z]/i.test(source) && /&lt;[a-z]/i.test(source)) {
		source = cheerio.load(`<div>${source}</div>`)('div').text();
	}
	const $ = cheerio.load(`<div id="root">${source}</div>`);
	$('script, style').remove();
	$('br').replaceWith('\n');
	$('li').each((_, el) => {
		$(el).prepend('- ');
	});
	$('p, div, li, ul, ol, h1, h2, h3, h4, h5, h6, tr, section').each((_, el) => {
		$(el).append('\n');
	});
	return $('#root')
		.text()
		.replace(/[ \t\u00a0]+/g, ' ')
		.replace(/ *\n */g, '\n')
		.replace(/\n{3,}/g, '\n\n')
		.trim();
}

function str(v: Json | undefined): string | null {
	if (typeof v === 'string') return v.replace(/\s+/g, ' ').trim() || null;
	if (typeof v === 'number') return String(v);
	if (isObj(v)) return str(v.name);
	return null;
}

function place(v: Json): string | null {
	if (!isObj(v)) return str(v);
	const address = isObj(v.address) ? v.address : typeof v.address === 'string' ? null : v;
	if (!address) return str(v.address);
	const parts = [address.addressLocality, address.addressRegion, address.addressCountry]
		.map((p) => str(p))
		.filter((p): p is string => !!p);
	return [...new Set(parts)].join(', ') || str(v.name);
}

function day(v: Json | undefined): string | null {
	const value = str(v);
	const m = value && /^(\d{4}-\d{2}-\d{2})/.exec(value);
	return m ? m[1] : null;
}

function salary(v: Json | undefined): string | null {
	if (!isObj(v)) return str(v);
	const value = isObj(v.value) ? v.value : v;
	const amount =
		value.minValue != null && value.maxValue != null
			? `${str(value.minValue)} to ${str(value.maxValue)}`
			: (str(value.value) ?? str(value.minValue) ?? str(value.maxValue));
	if (!amount) return null;
	const unit = str(value.unitText ?? v.unitText);
	return [str(v.currency), amount, unit ? `per ${unit.toLowerCase()}` : null]
		.filter(Boolean)
		.join(' ');
}

function url(v: Json | undefined): string | null {
	const value = str(v);
	return value && /^https?:\/\/\S+$/i.test(value) ? value : null;
}

function toPosting(job: Obj, pageUrl: string | null): FoundPosting {
	const title = str(job.title) ?? str(job.name);
	const company = str(job.hiringOrganization);
	const locations = list(job.jobLocation)
		.map(place)
		.filter((p): p is string => !!p);
	const remote = list(job.jobLocationType).some((t) => t === 'TELECOMMUTE');
	const applicantArea = list(job.applicantLocationRequirements)
		.map(place)
		.filter(Boolean)
		.join('; ');
	const closesOn = day(job.validThrough);
	const sourceUrl = url(job.url) ?? url(job.sameAs) ?? pageUrl;
	const employment = list(job.employmentType)
		.map((t) => str(t)?.replace(/_/g, ' ').toLowerCase())
		.filter(Boolean)
		.join(', ');
	const description = typeof job.description === 'string' ? htmlToText(job.description) : '';

	const text = postingText(
		[
			['Title', title],
			['Company', company],
			['Location', locations.join('; ')],
			[
				'Remote',
				remote ? `yes${applicantArea ? `, for applicants in ${applicantArea}` : ''}` : null
			],
			['Employment type', employment],
			['Salary', salary(job.baseSalary) ?? salary(job.estimatedSalary)],
			['Posted', day(job.datePosted)],
			['Apply by', closesOn],
			['URL', sourceUrl]
		],
		description
	);
	return {
		text,
		title,
		given: {
			title: title?.slice(0, 255) ?? null,
			company: company?.slice(0, 255) ?? null,
			office_location: locations[0]?.slice(0, 255) ?? null,
			source_url: sourceUrl,
			closes_on: closesOn
		}
	};
}

export interface StructuredPostings {
	postings: FoundPosting[];
	dropped: number;
}

function fromObjects(found: Obj[], pageUrl: string | null): StructuredPostings {
	// The same posting twice on one page (a block per language, or the same
	// block in head and body) is one posting.
	const seen = new Set<string>();
	const postings: FoundPosting[] = [];
	for (const job of found) {
		const posting = toPosting(job, pageUrl);
		if (!posting.title && !posting.text) continue;
		const key = `${posting.given?.source_url ?? ''}|${posting.title ?? ''}|${posting.given?.company ?? ''}`;
		if (seen.has(key)) continue;
		seen.add(key);
		postings.push(posting);
	}
	return {
		postings: postings.slice(0, MAX_POSTINGS),
		dropped: Math.max(0, postings.length - MAX_POSTINGS)
	};
}

/** The JobPosting blocks of an HTML page; none when it has none. */
export function jobPostingsInHtml(html: string): StructuredPostings {
	if (!/application\/ld\+json/i.test(html)) return { postings: [], dropped: 0 };
	const $ = cheerio.load(html);
	const found: Obj[] = [];
	$('script[type="application/ld+json" i]').each((_, el) => {
		collect(parseBlock($(el).text()), found);
	});
	// A page saved from the browser often says where it came from.
	const pageUrl =
		url($('link[rel="canonical"]').attr('href')) ??
		url($('meta[property="og:url"]').attr('content'));
	return fromObjects(found, pageUrl);
}

/** The JobPosting objects in a JSON file: one, a list, or a feed that nests them. */
export function jobPostingsInJson(text: string): StructuredPostings {
	const found: Obj[] = [];
	collect(parseBlock(text), found);
	return fromObjects(found, null);
}
