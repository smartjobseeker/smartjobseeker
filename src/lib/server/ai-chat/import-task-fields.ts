/**
 * What an import task searches for, as the fields an agent sends and the words
 * the applicant reads. For the verbs that set one up (import-task-capabilities.ts)
 * and the one that starts them (start-import-capability.ts).
 */
import {
	defaultValueKey,
	normalizeFilters,
	SEARCH_FILTER_DEFINITIONS,
	SEARCH_FILTER_NAMES,
	type SearchFilterName
} from '#lib/job-platforms/search-filters.ts';
import { type TaskWhere, whereNames, whereOf } from '#lib/import-tasks/where.ts';
import { renderValue } from './field-changes';

/** The list the tasks are on. */
export const IMPORT_TASKS_PAGE = { name: 'Import Tasks', path: '/jobs/import/tasks' };

export const importTaskPath = (id: number) => `${IMPORT_TASKS_PAGE.path}/${id}`;

export const SITE = 'import.platform_id';
export const KEYWORDS = 'import.keywords';
export const PLACES = 'import.places';
export const REMOTE = 'import.remote_anywhere';
export const NOTE = 'import.note';
export const MAX_JOBS = 'import.max_jobs';
export const PAUSED = 'import.paused';
/** No field an agent sends: on a card, the device the task runs on. */
export const DEVICE = 'import.device';
export const filterField = (name: SearchFilterName) => `import.${name}`;

/** One value each, as in the task form. The rest take several. */
export const SINGLE: SearchFilterName[] = ['sort_by', 'time_posted'];

export const LABELS: Record<string, string> = {
	[SITE]: 'Job site',
	[KEYWORDS]: 'Keywords',
	[PLACES]: 'Where',
	[REMOTE]: 'Remote jobs open worldwide',
	[MAX_JOBS]: 'Most jobs per run',
	[NOTE]: 'Note',
	[PAUSED]: 'Paused',
	[DEVICE]: 'Runs on',
	...Object.fromEntries(
		SEARCH_FILTER_NAMES.map((name) => [filterField(name), SEARCH_FILTER_DEFINITIONS[name].label])
	)
};

export { MAX_JOBS_PER_RUN as JOBS_MAX } from '#lib/import-tasks/limits.ts';

export const text = (value: unknown): string | null =>
	(typeof value === 'string' && value.trim()) || null;

export function list(value: unknown): string[] {
	const values = Array.isArray(value) ? value : value ? [value] : [];
	return values.map((v) => String(v).trim()).filter(Boolean);
}

/** The value keys a filter field asks for, less the one that means "do not filter". */
export const wanted = (name: SearchFilterName, value: unknown) =>
	list(value).filter((key) => key !== defaultValueKey(name));

export const isFeed = (site: { fetch_mode: string } | null | undefined) =>
	site?.fetch_mode === 'feed';

/** A value as the applicant reads it: the filter's words, not its keys. */
export function shown(field: string, value: unknown): string {
	const name = SEARCH_FILTER_NAMES.find((filter) => filterField(filter) === field);
	if (!name) return renderValue(Array.isArray(value) ? value.join('; ') : value);
	const { values } = SEARCH_FILTER_DEFINITIONS[name];
	return renderValue(
		wanted(name, value)
			.map((key) => values[key] ?? key)
			.join(', ')
	);
}

/** The columns that say what a task searches for. */
export interface TaskSearch extends TaskWhere {
	search_term: string | null;
	search_filters: unknown;
	max_jobs: number | null;
	note: string | null;
	job_platform: { name: string; fetch_mode: string } | null;
}

/** A task's search under the fields' own names. */
export function searchFields(task: TaskSearch): Record<string, unknown> {
	const feed = isFeed(task.job_platform);
	const where = whereOf(task, feed);
	const filters = normalizeFilters(task.search_filters as Record<string, unknown>);
	return {
		[KEYWORDS]: task.search_term,
		[PLACES]: whereNames(where, feed),
		[REMOTE]: where.remote,
		...Object.fromEntries(
			SEARCH_FILTER_NAMES.map((name) => {
				const keys = wanted(name, filters[name]);
				return [filterField(name), SINGLE.includes(name) ? (keys[0] ?? null) : keys];
			})
		),
		[MAX_JOBS]: task.max_jobs,
		[NOTE]: task.note
	};
}

export const taskLabel = (
	site: string | null | undefined,
	note: string | null,
	keywords: string | null
) => [site ?? 'Import', note ?? keywords].filter(Boolean).join(': ');

/** The name a result, a request and the history give a task. */
export function importTaskLabel(
	task: Pick<TaskSearch, 'search_term' | 'note'> & { job_platform: { name: string } | null }
): string {
	return taskLabel(task.job_platform?.name, task.note, task.search_term);
}
