/** What kind of task it is, which decides what its page and its settings show. */
import type { PageData } from './$types';

export function taskKind(
	task: PageData['searchTask'],
	{ browserProvider }: Pick<PageData, 'browserProvider'>
) {
	// A feed platform's run queries the ATS corpus on the worker: there is no
	// browser to watch, open or connect (planning/ATS-FEEDS.md).
	const isFeed = task.job_platform?.fetch_mode === 'feed';
	// Runs in the browser of a device of theirs, rather than in the server's own.
	const isTunnelMode =
		!isFeed &&
		(task.browser_provider === 'tunnel' ||
			(!task.browser_provider && browserProvider === 'tunnel'));
	// The site's search form is filled in: only with no Jobs URL of the task's own.
	const isSearched = isFeed || (!!task.job_platform?.search_page_url && !task.search_url);
	return { isFeed, isTunnelMode, isSearched };
}
