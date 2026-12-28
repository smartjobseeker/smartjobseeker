/**
 * An import task in a few words: what each group of its settings is on, and how
 * a run is going. The task's page keeps the settings and the run's jobs folded
 * away, and these lines are what it shows instead.
 */
import {
	defaultValueKey,
	normalizeFilters,
	SEARCH_FILTER_DEFINITIONS,
	SEARCH_FILTER_NAMES
} from '#lib/job-platforms/search-filters.ts';
import { MAX_JOBS_PER_RUN } from './limits.ts';
import { scheduleWords } from './schedule-words.ts';
import { toLoginMode } from './sign-in.ts';
import { whereNames, whereOf, type TaskWhere } from './where.ts';

const SEPARATOR = ' · ';

/** The keywords, the places and the filters that are not on their default. */
export function searchSummary(
	task: Partial<TaskWhere> & {
		search_term?: string | null;
		search_filters?: unknown;
		search_url?: string | null;
	},
	{ isFeed, usesPlace }: { isFeed: boolean; usesPlace: boolean }
): string {
	// Its own address is where it looks, whatever else is filled in.
	if (task.search_url && !isFeed) return 'What is at its Jobs URL';

	const parts: string[] = [];
	const term = task.search_term?.trim();
	if (term) parts.push(term);

	if (usesPlace) {
		const where = whereOf(
			{
				search_places: task.search_places ?? null,
				search_location: task.search_location ?? null,
				search_remote_anywhere: task.search_remote_anywhere ?? false
			},
			isFeed
		);
		parts.push(...whereNames(where, isFeed));
		if (isFeed && where.remote) parts.push('Remote from any country');
	}

	const filters = normalizeFilters(task.search_filters as Record<string, unknown> | null);
	for (const name of SEARCH_FILTER_NAMES) {
		const chosen = (filters[name] ?? []).filter((key) => key !== defaultValueKey(name));
		if (chosen.length > 0) {
			parts.push(chosen.map((key) => SEARCH_FILTER_DEFINITIONS[name].values[key]).join(' or '));
		}
	}
	return parts.join(SEPARATOR) || 'Everything the site lists';
}

export function scheduleSummary(
	task: { schedule_interval_hours?: number | null; schedule_preferred_hour?: number | null },
	isFeed: boolean
): string {
	if (!task.schedule_interval_hours) return 'Only when you press Start';
	const words = scheduleWords(
		task.schedule_interval_hours,
		task.schedule_preferred_hour ?? 9,
		isFeed
	);
	return words[0].toUpperCase() + words.slice(1);
}

export function amountSummary(task: {
	max_jobs?: number | null;
	skip_existing?: boolean | null;
	stop_after_duplicates?: number | null;
	skip_first?: number | null;
}): string {
	const parts = [`Up to ${jobs(Math.min(task.max_jobs || MAX_JOBS_PER_RUN, MAX_JOBS_PER_RUN))}`];
	parts.push(task.skip_existing ? 'skips jobs you have' : 'updates jobs you have');
	if (task.stop_after_duplicates) parts.push(`stops after ${task.stop_after_duplicates} in a row`);
	if (task.skip_first) parts.push(`skips the first ${task.skip_first}`);
	return parts.join(SEPARATOR);
}

export function signInSummary(task: {
	login_mode?: string | null;
	job_platform?: { login_page_url?: string | null } | null;
}): string {
	if (toLoginMode(task.login_mode) === 'none') return 'Runs without signing in';
	return task.job_platform?.login_page_url ? 'You sign in, in the browser' : 'Not needed';
}

export interface RunStats {
	total: number;
	completed: number;
	skipped: number;
	error: number;
	new: number;
	existing: number;
}

const jobs = (count: number) => `${count} ${count === 1 ? 'job' : 'jobs'}`;

/** What a run brought in, or null when it read no job. */
export function runResult(stats: RunStats | undefined): string | null {
	if (!stats?.total) return null;
	const parts = [
		stats.new > 0 ? `${stats.new} new ${stats.new === 1 ? 'job' : 'jobs'}` : 'No new jobs'
	];
	if (stats.existing > 0) parts.push(`${stats.existing} you already had`);
	if (stats.skipped > 0) parts.push(`${stats.skipped} skipped`);
	if (stats.error > 0) parts.push(`${stats.error} failed`);
	return parts.join(SEPARATOR);
}

/** How far a run is through the jobs it has found, or null before it found any. */
export function runProgress(
	stats: RunStats | undefined
): { done: number; total: number; text: string } | null {
	if (!stats?.total) return null;
	const done = stats.completed + stats.skipped + stats.error;
	const parts = [`${done} of ${jobs(stats.total)} read`];
	if (stats.new > 0) parts.push(`${stats.new} new`);
	return { done, total: stats.total, text: parts.join(SEPARATOR) };
}
