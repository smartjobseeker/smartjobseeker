/**
 * What a site check found out about a job site by reading its search page: whether
 * it asks for a sign-in, and which of our filters it has. The worker writes it
 * (cloud `search-form-probe/site-check.ts`), an admin reads it and decides whether
 * the site's row takes it over.
 *
 * General facts only: addresses without their query and the names of choices that
 * match ours. Nothing else a page says is kept, since the browser may be signed in.
 */
import {
	SEARCH_FILTER_DEFINITIONS,
	SOURCE_APPLIED_FILTER_NAMES,
	markableUnsupportedValues,
	type SearchFilterName
} from './search-filters.ts';

/** `unknown` is no answer: the filter was not on show, or could not be read. */
export type FilterVerdict = 'found' | 'missing' | 'unknown';

export interface FilterCheck {
	/** Per value of ours, without the default. */
	values: Record<string, FilterVerdict>;
	/** What the site calls the values that were found. */
	called: Record<string, string>;
	/** Why values are unknown, when they are. */
	why?: string;
}

/** `sign_in`: a sign-in page came instead. `human_check`: nothing could be seen. */
export type SiteAccess = 'open' | 'sign_in' | 'human_check';

export interface SiteCheck {
	/** Where the search page led to. */
	page_url: string;
	access: SiteAccess;
	/** Null when the page did not say. An open page then proves less: see `accessText`. */
	signed_in: boolean | null;
	/** The page to sign in on, when that is what came. */
	sign_in_url: string | null;
	keywords: boolean;
	location: boolean;
	/** Empty when the page was not reached. */
	filters: Partial<Record<SearchFilterName, FilterCheck>>;
}

export const RUN_KINDS = ['form_test', 'site_check'] as const;
export type RunKind = (typeof RUN_KINDS)[number];

export const isRunKind = (value: unknown): value is RunKind =>
	(RUN_KINDS as readonly unknown[]).includes(value);

export function accessText(check: SiteCheck): string {
	if (check.access === 'human_check') {
		return 'Asked for a human check, so nothing could be read';
	}
	if (check.access === 'sign_in') return 'Asks you to sign in first';
	return check.signed_in
		? 'Opened, in a browser that is signed in. What a visitor sees was not checked'
		: 'Opens without signing in';
}

/** What the row of a site says now, as far as a check has something to say about it. */
export interface SiteSettings {
	sign_in_first: boolean;
	login_page_url: string | null;
	unsupported_filters: Partial<Record<SearchFilterName, string[]>>;
}

export interface SiteCheckProposal {
	/** The settings to save, or null when the row already says all of this. */
	settings: SiteSettings | null;
	/** The same, a sentence for each change. */
	changes: string[];
}

/**
 * What the site's row would become. A check only speaks for what it saw: an
 * unknown value stays as it is, and that a page opened never turns signing in
 * first off, because a visitor may get to see fewer jobs than a member.
 */
export function proposalOf(check: SiteCheck, now: SiteSettings): SiteCheckProposal {
	const changes: string[] = [];
	const next: SiteSettings = { ...now, unsupported_filters: { ...now.unsupported_filters } };

	const signInUrl = now.login_page_url || check.sign_in_url;
	if (check.access === 'sign_in' && !now.sign_in_first && signInUrl) {
		next.sign_in_first = true;
		next.login_page_url = signInUrl;
		changes.push(
			now.login_page_url ? 'Sign in first' : `Sign in first, on ${signInUrl}`
		);
	}

	for (const name of SOURCE_APPLIED_FILTER_NAMES) {
		const { label, values } = SEARCH_FILTER_DEFINITIONS[name];
		const listed = now.unsupported_filters[name] ?? [];
		const verdicts = check.filters[name]?.values ?? {};
		const ours = markableUnsupportedValues(name);
		const add = ours.filter((v) => verdicts[v] === 'missing' && !listed.includes(v));
		const remove = ours.filter((v) => verdicts[v] === 'found' && listed.includes(v));
		for (const v of add) changes.push(`Not on this site: ${label}, ${values[v]}`);
		for (const v of remove) changes.push(`On this site after all: ${label}, ${values[v]}`);
		if (add.length === 0 && remove.length === 0) continue;
		const list = [...listed.filter((v) => !remove.includes(v)), ...add];
		if (list.length > 0) next.unsupported_filters[name] = list;
		else delete next.unsupported_filters[name];
	}

	return { settings: changes.length > 0 ? next : null, changes };
}
