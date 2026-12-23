/**
 * The job list's views: one list, looked at three ways. They are tabs on /jobs,
 * and the sidebar's Jobs link opens the one used last on this device.
 *
 * Each view has its own filters, and opens with the ones last picked in it:
 * looking for new work and going back over saved jobs are different tasks, and
 * a filter from the first would hide jobs in the second. Only the search text
 * carries across, so what isn't in one view can be looked for in the next.
 *
 * Jobs marked Not interested have no view. Marking one is asking not to see it
 * again, so Top matches and All leave them out and say how many, and
 * `status=rejected` lists them within the view it was asked from.
 */

export type JobsView = 'top' | 'all' | 'saved';

export const JOBS_VIEWS: { view: JobsView; label: string; sort: string; status: string }[] = [
	{ view: 'top', label: 'Top matches', sort: 'top', status: '' },
	{ view: 'all', label: 'All', sort: '', status: '' },
	{ view: 'saved', label: 'Saved', sort: '', status: 'saved' }
];

/**
 * Which view the list's `status` and `sort` params show. The jobs marked Not
 * interested belong to the view they were left out of. Null when it is none
 * of them, as with both marks at once (`status=saved,rejected`), which an
 * older link can still carry.
 */
export function jobsViewOf(status: string, sort: string): JobsView | null {
	if (status && status !== 'rejected') {
		return JOBS_VIEWS.find((v) => v.status === status)?.view ?? null;
	}
	return sort === 'top' ? 'top' : 'all';
}

/**
 * The filters a view brings back, by their URL param. The search text is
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
export function jobsViewHref(view: JobsView, filters: JobsFilters = {}, search = ''): string {
	const v = JOBS_VIEWS.find((x) => x.view === view)!;
	const params: [string, string][] = [
		['status', v.status],
		['sort', v.sort],
		['q', search],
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

type FiltersByView = Record<JobsView, JobsFilters>;

function cleanFiltersByView(raw: unknown): FiltersByView {
	const source = (raw ?? {}) as Record<string, unknown>;
	return {
		top: cleanFilters(source.top),
		all: cleanFilters(source.all),
		saved: cleanFilters(source.saved)
	};
}

/** Null when storage is off (private mode, blocked) or holds junk. */
function storedFilters(profileId: number): FiltersByView | null {
	try {
		return cleanFiltersByView(JSON.parse(localStorage.getItem(filtersKey(profileId)) ?? 'null'));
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
const remembered = $state<{ view: JobsView; filters: FiltersByView }>({
	view: 'top',
	filters: cleanFiltersByView(null)
});

export const jobsView = {
	/** Where a link back to the list goes: the view used last. */
	get href(): string {
		return jobsViewHref(remembered.view, remembered.filters[remembered.view]);
	},
	/** Where a view's tab goes: its own filters, and the search under way. */
	tabHref(view: JobsView, search: string): string {
		return jobsViewHref(view, remembered.filters[view], search);
	}
};

export function restoreJobsView(profileId: number | undefined): void {
	const view = storedView();
	if (view) remembered.view = view;
	remembered.filters =
		(profileId !== undefined && storedFilters(profileId)) || cleanFiltersByView(null);
}

export function rememberJobsView(view: JobsView): void {
	remembered.view = view;
	store(VIEW_KEY, view);
}

/**
 * Call with what someone picked, not with what the page shows. A link that
 * carries its own filters (the digest's, the overview's) opens as written, and
 * must not replace theirs. An empty value forgets that filter.
 */
export function rememberJobsFilters(
	view: JobsView,
	changes: Record<string, string | undefined>,
	profileId: number
): void {
	// From storage first: another browser tab may have picked since.
	const filters = storedFilters(profileId) ?? remembered.filters;
	remembered.filters = {
		...filters,
		[view]: cleanFilters({ ...filters[view], ...changes })
	};
	store(filtersKey(profileId), JSON.stringify(remembered.filters));
}
