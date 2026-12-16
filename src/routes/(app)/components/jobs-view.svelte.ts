/**
 * The job list's views: one list, looked at four ways. They are tabs on /jobs,
 * and the sidebar's Jobs link opens the one used last on this device.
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

/** The bare list URL for a view, with no other filter. */
export function jobsViewHref(view: JobsView): string {
	const v = JOBS_VIEWS.find((x) => x.view === view)!;
	// Fixed words from the table above, so nothing here needs encoding.
	const query = [v.status && `status=${v.status}`, v.sort && `sort=${v.sort}`].filter(Boolean);
	return query.length ? `/jobs?${query.join('&')}` : '/jobs';
}

const STORAGE_KEY = 'sjs.jobs.view';

/**
 * Opens on Top matches until a view has been picked on this device: the best
 * fits first is what the list is for. A bare /jobs stays All, so links to it
 * keep their meaning.
 *
 * The remembered view is taken only after hydration (`restoreJobsView`):
 * Svelte keeps the server's value for an href that differs at hydration.
 */
export const jobsView = $state({ href: jobsViewHref('top') });

export function restoreJobsView(): void {
	try {
		const stored = localStorage.getItem(STORAGE_KEY) as JobsView | null;
		if (stored && JOBS_VIEWS.some((v) => v.view === stored)) {
			jobsView.href = jobsViewHref(stored);
		}
	} catch {
		// Storage can be off (private mode, blocked): the link stays on the plain list.
	}
}

export function rememberJobsView(view: JobsView): void {
	jobsView.href = jobsViewHref(view);
	try {
		localStorage.setItem(STORAGE_KEY, view);
	} catch {
		// As above: remembering is a convenience, never a failure.
	}
}
