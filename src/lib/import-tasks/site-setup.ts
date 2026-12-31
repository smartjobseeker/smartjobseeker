/**
 * Setting up a job site that somebody added themselves: the app opens it in their
 * browser and sees whether it asks for a sign-in and which of our filters it has
 * (sjs-ops planning/SITE-SETUP.md). What the task's page says about it.
 */
import type { SiteCheck } from '../job-platforms/site-check';
import {
	SEARCH_FILTER_DEFINITIONS,
	SOURCE_APPLIED_FILTER_NAMES,
	type SearchFilterValue
} from '../job-platforms/search-filters';

export interface SiteSetup {
	status: 'working' | 'done' | 'failed';
	/** Why it failed. */
	message: string | null;
	/** What it found, when it is done. */
	check: SiteCheck | null;
}

/** The page opened and can be searched, so nothing is left to do. */
export function isSetUp(setup: SiteSetup | null): boolean {
	return setup?.status === 'done' && setup.check?.access === 'open' && setup.check.keywords;
}

/** Each looks at a page through the user's own browser, and costs a model call. */
export const SITE_SETUPS_A_DAY = 10;

const listed = (words: string[]): string =>
	words.length < 2 ? (words[0] ?? '') : `${words.slice(0, -1).join(', ')} and ${words.at(-1)}`;

/** What a check found, a sentence each. */
export function setupFindings(check: SiteCheck): string[] {
	if (check.access === 'human_check') {
		return [
			'The site asked for a human check, so nothing could be read. Open the browser, answer it, and set up again.'
		];
	}
	if (check.access === 'sign_in') {
		return [
			'The site asks you to sign in first. Set up again after you did, to see which filters it has.'
		];
	}
	const said = [
		check.signed_in
			? 'The page opened. Your browser is signed in there, so we did not see whether you have to be.'
			: 'It shows its jobs page without signing in.'
	];
	if (!check.keywords) {
		said.push('We saw no box for search words there. Check that this is the page you search on.');
	}
	const filters = (verdict: 'found' | 'missing' | 'unknown') =>
		SOURCE_APPLIED_FILTER_NAMES.flatMap((name) => {
			const { label, values } = SEARCH_FILTER_DEFINITIONS[name];
			const verdicts = Object.entries(check.filters[name]?.values ?? {});
			const which = verdicts.filter(([, v]) => v === verdict).map(([value]) => values[value]);
			if (which.length === 0) return [];
			return which.length === verdicts.length ? [label] : [`${label} (${which.join(', ')})`];
		});
	const [found, missing, unknown] = [filters('found'), filters('missing'), filters('unknown')];
	if (found.length > 0) said.push(`Filters it has: ${listed(found)}.`);
	if (missing.length > 0) said.push(`Not there: ${listed(missing)}.`);
	if (unknown.length > 0) {
		said.push(
			`We couldn't tell: ${listed(unknown)}. You can use these, and an import will try them.`
		);
	}
	return said;
}

/**
 * What becomes of the filters that a task asks for and its site does not have. The
 * work location is looked at again when jobs are matched; the order and the date
 * are only ever set on the site.
 */
export function missingFilterNotes(
	filters: Record<string, SearchFilterValue>,
	unsupported: Record<string, string[]> | null | undefined,
	siteName: string
): string[] {
	return SOURCE_APPLIED_FILTER_NAMES.flatMap((name) => {
		const { label, values } = SEARCH_FILTER_DEFINITIONS[name];
		const missing = [filters[name] ?? []]
			.flat()
			.filter((value) => unsupported?.[name]?.includes(value))
			.map((value) => values[value] ?? value);
		if (missing.length === 0) return [];
		const lead = `${siteName} has no filter for ${label.toLowerCase()}: ${listed(missing)}.`;
		return name === 'work_location'
			? [`${lead} The import brings in other jobs too, and matching sorts them out.`]
			: [`${lead} The import leaves it out.`];
	});
}
