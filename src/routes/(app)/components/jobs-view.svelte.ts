import { untrack } from 'svelte';

/**
 * The job list's views: one list, looked at four ways. They are tabs on /jobs,
 * and the sidebar's Jobs link opens the one used last on this device, with the
 * filters last picked there.
 *
 * A view is only the params below. Every other filter on the page (search,
 * platform, date posted, pay) carries across when the view changes.
 */

export type JobsView = 'top' | 'all' | 'saved' | 'rejected';

export const JOBS_VIEWS: { view: JobsView; label: string; sort: string; status: string }[] = [
	{ view: 'top', label: 'Top matches', sort: 'top', status: '' },
	{ view: 'all', label: 'All', sort: '', status: '' },
	{ view: 'saved', label: 'Saved', sort: '', status: 'saved' },
	{ view: 'rejected', label: 'Not interested', sort: '', status: 'rejected' }
];

/**
 * Which view the list's `status` and `sort` params show. Null when it is none
 * of them, as with both marks at once (`status=saved,rejected`), which an
 * older link can still carry.
 */
export function jobsViewOf(status: string, sort: string): JobsView | null {
	if (status) {
		return JOBS_VIEWS.find((v) => v.status === status)?.view ?? null;
	}
	return sort === 'top' ? 'top' : 'all';
}

/**
 * The filters the Jobs link brings back, by their URL param. The search text is
 * not one of them: it is a lookup, and an old one is the easiest way to an
 * empty list nobody can explain.
 */
const REMEMBERED_FILTERS = [
	'platform',
	'workLocation',
	'jobType',
	'minScore',
	'datePosted',
	'pay'
] as const;

export type JobsFilters = Partial<Record<(typeof REMEMBERED_FILTERS)[number], string>>;

/** The list URL for a view, with these filters and no others. */
export function jobsViewHref(view: JobsView, filters: JobsFilters = {}): string {
	const v = JOBS_VIEWS.find((x) => x.view === view)!;
	const params: [string, string][] = [
		['status', v.status],
		['sort', v.sort],
		...REMEMBERED_FILTERS.map((key): [string, string] => [key, filters[key] ?? ''])
	];
	// Built and read in one go, so there is nothing for a reactive copy to track.
	// eslint-disable-next-line svelte/prefer-svelte-reactivity
	const query = new URLSearchParams(params.filter(([, value]) => value)).toString();
	return query ? `/jobs?${query}` : '/jobs';
}

const VIEW_KEY = 'sjs.jobs.view';
/** Per profile: two profiles on one account can look for different work. */
const filtersKey = (profileId: number) => `sjs.jobs.filters.${profileId}`;

/** Keeps only filters we know, with a value: storage can hold anything. */
function cleanFilters(raw: unknown): JobsFilters {
	const source = (raw ?? {}) as Record<string, unknown>;
	const filters: JobsFilters = {};
	for (const key of REMEMBERED_FILTERS) {
		const value = source[key];
		if (typeof value === 'string' && value) filters[key] = value;
	}
	return filters;
}

/** Null when storage is off (private mode, blocked) or holds junk. */
function storedFilters(profileId: number): JobsFilters | null {
	try {
		return cleanFilters(JSON.parse(localStorage.getItem(filtersKey(profileId)) ?? 'null'));
	} catch {
		return null;
	}
}

function storedView(): JobsView | null {
	try {
		const stored = localStorage.getItem(VIEW_KEY);
		return JOBS_VIEWS.find((v) => v.view === stored)?.view ?? null;
	} catch {
		return null;
	}
}

function store(key: string, value: string): void {
	try {
		localStorage.setItem(key, value);
	} catch {
		// Remembering is a convenience, never a failure.
	}
}

/**
 * Opens on Top matches until a view has been picked on this device: the best
 * fits first is what the list is for. A bare /jobs stays All with no filters,
 * so links to it keep their meaning.
 *
 * What is remembered is taken only after hydration (`restoreJobsView`):
 * Svelte keeps the server's value for an href that differs at hydration.
 */
const remembered = $state<{ view: JobsView; filters: JobsFilters }>({ view: 'top', filters: {} });

export const jobsView = {
	/** Where a link back to the list goes. */
	get href(): string {
		return jobsViewHref(remembered.view, remembered.filters);
	}
};

export function restoreJobsView(profileId: number | undefined): void {
	const view = storedView();
	if (view) remembered.view = view;
	remembered.filters = (profileId !== undefined && storedFilters(profileId)) || {};
}

export function rememberJobsView(view: JobsView, profileId: number): void {
	remembered.view = view;
	store(VIEW_KEY, view);
	// Top matches is its own ranking, so going there leaves a score threshold.
	if (view === 'top') rememberJobsFilters({ minScore: '' }, profileId);
}

/**
 * Call with what someone picked, not with what the page shows. A link that
 * carries its own filters (the digest's, the overview's) opens as written, and
 * must not replace theirs. An empty value forgets that filter.
 */
export function rememberJobsFilters(
	changes: Record<string, string | undefined>,
	profileId: number
): void {
	// Untracked: callers run in effects, which must not depend on what this writes.
	untrack(() => {
		// From storage first: the list page's effects run before the sidebar has
		// restored anything, and another tab may have picked since.
		const current = storedFilters(profileId) ?? remembered.filters;
		remembered.filters = cleanFilters({ ...current, ...changes });
		store(filtersKey(profileId), JSON.stringify(remembered.filters));
	});
}
