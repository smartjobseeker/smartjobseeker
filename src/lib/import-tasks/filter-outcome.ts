/** What became of a task's filters on the site's own search form, and how it is told. */
import {
	LOCALLY_BACKSTOPPED_SOURCE_FILTERS,
	SEARCH_FILTER_DEFINITIONS,
	type SearchFilterName
} from '#lib/job-platforms/search-filters.ts';

/** Each filter value apart, as `work_location=remote`. */
export interface FilterOutcome {
	applied: string[];
	missed: string[];
	/** What a feed search did besides, in sentences for the user (`feed/find-jobs.ts`). */
	notes?: string[];
}

const split = (selection: string) => {
	const at = selection.indexOf('=');
	return { name: selection.slice(0, at) as SearchFilterName, value: selection.slice(at + 1) };
};

/** `work_location=remote` as "Work location: Remote", or as it is when unknown. */
export function filterLabel(selection: string): string {
	const { name, value } = split(selection);
	const definition = SEARCH_FILTER_DEFINITIONS[name];
	if (!definition) return selection;
	const values = definition.values as Record<string, string>;
	return `${definition.label}: ${values[value] ?? value}`;
}

/** The note in a run's details, or null when every filter was set. */
export function missedFiltersNote(outcome: FilterOutcome | null | undefined): string | null {
	const missed = outcome?.missed ?? [];
	if (missed.length === 0) return null;
	const matchedLater = missed.every((s) =>
		LOCALLY_BACKSTOPPED_SOURCE_FILTERS.includes(split(s).name)
	);
	return (
		`Not set on the site: ${missed.map(filterLabel).join(', ')}. ` +
		(matchedLater
			? 'The run may have imported more than you asked for. Matching leaves out what does not fit.'
			: 'The run may have imported jobs outside this filter.')
	);
}
