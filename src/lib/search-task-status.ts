import {
	faBan,
	faCheck,
	faCircle,
	faExclamationTriangle,
	faTimes
} from '@fortawesome/free-solid-svg-icons';
import type { IconDefinition } from '@fortawesome/free-solid-svg-icons';

/** How a run that brought in nothing, without an error, ends. */
export const NO_NEW_JOBS = 'No new jobs found';

/**
 * The status to show. A run that found nothing new is stored as `partial`,
 * because it can also mean the page could not be read and the site's record
 * must not count it as a success (`import-tasks/site-record.ts`). For the user
 * it is an ordinary result, not a warning.
 */
export function shownStatus<S extends string | null>(
	status: S,
	message: string | null | undefined
): S | 'success' {
	return status === 'partial' && message?.startsWith(NO_NEW_JOBS) ? 'success' : status;
}

interface SearchTaskStatusInput {
	status: string | null;
	status_message?: string | null;
	last_run: Date | string | null;
}

interface SearchTaskStatusResult {
	/**
	 * The icon to render. For spinner statuses (running/queued/stopping) the
	 * caller renders `<Spinner>` instead, but we still return a real icon
	 * here so the type stays `IconDefinition` (FontAwesome's `IconProp`
	 * doesn't accept null) and consumer markup stays simple.
	 */
	icon: IconDefinition;
	colorClass: string;
	iconSize: string;
	spinner: boolean;
}

/** What can ask for the user's attention on a task, most urgent first. */
export const TASK_ATTENTIONS = ['blocked', 'failing', 'partial'] as const;
export type TaskAttention = (typeof TASK_ATTENTIONS)[number];

interface AttentionInput {
	status: string | null;
	status_message: string | null;
	is_active: boolean;
	/** Set when the app switched the task off after weeks of failed logins. */
	auto_disabled_at: Date | string | null;
	/** Set when the user paused the task. */
	user_paused_at: Date | string | null;
}

/**
 * Why a task needs a look, or null. The overview's counts and the filter on the
 * import tasks page both go by this, so a count always matches its list.
 */
export function searchTaskAttention(task: AttentionInput): TaskAttention | null {
	if (task.status === 'blocked') return 'blocked';
	if (['running', 'queued', 'stopping'].includes(task.status ?? '')) return null;
	if (!task.is_active) {
		// Switched off by the app, not by the user: nothing happens until they act.
		return task.auto_disabled_at && !task.user_paused_at ? 'blocked' : null;
	}
	if (task.status === 'error') return 'failing';
	if (shownStatus(task.status, task.status_message) === 'partial') return 'partial';
	return null;
}

/** What the overview says about all of a profile's search tasks in one line. */
export interface SearchTaskSummary {
	total: number;
	active: number;
	/** The last run failed, and the task is still switched on. */
	failing: number;
	/** Nothing happens until the user acts: a stopped run, or a task the app switched off. */
	blocked: number;
	/** The last run finished with something left undone, and the task is on. */
	partial: number;
}

export function summarizeSearchTasks(tasks: readonly AttentionInput[]): SearchTaskSummary {
	const count = (kind: TaskAttention) =>
		tasks.filter((t) => searchTaskAttention(t) === kind).length;
	return {
		total: tasks.length,
		active: tasks.filter((t) => t.is_active).length,
		failing: count('failing'),
		blocked: count('blocked'),
		partial: count('partial')
	};
}

/**
 * The filter a `?show=` asks for. Null for an unknown one, and for one with no
 * tasks left, so an old link or the last task fixed shows the whole list.
 */
export function attentionFilter(
	show: string | null,
	summary: SearchTaskSummary
): TaskAttention | null {
	const kind = TASK_ATTENTIONS.find((k) => k === show);
	return kind && summary[kind] > 0 ? kind : null;
}

export function getSearchTaskStatusIcon(task: SearchTaskStatusInput): SearchTaskStatusResult {
	const status = shownStatus(task.status, task.status_message);
	if (task.status === 'running' || task.status === 'queued') {
		return {
			icon: faCircle, // unused — spinner template branch renders <Spinner>
			colorClass: 'text-blue-500',
			iconSize: 'w-3 h-3',
			spinner: true
		};
	}
	if (task.status === 'stopping') {
		return {
			icon: faCircle, // unused — spinner template branch renders <Spinner>
			colorClass: 'text-orange-500',
			iconSize: 'w-3 h-3',
			spinner: true
		};
	}
	if (status === 'success') {
		return {
			icon: faCheck,
			colorClass: 'text-[var(--dash-success)]',
			iconSize: 'w-3 h-3',
			spinner: false
		};
	}
	if (task.status === 'error') {
		return {
			icon: faTimes,
			colorClass: 'text-red-500',
			iconSize: 'w-3 h-3',
			spinner: false
		};
	}
	if (status === 'blocked' || status === 'partial') {
		return {
			icon: faExclamationTriangle,
			colorClass: 'text-yellow-500',
			iconSize: 'w-3 h-3',
			spinner: false
		};
	}
	if (task.status === 'cancelled') {
		return {
			icon: faBan,
			colorClass: 'text-[var(--dash-text-muted)]',
			iconSize: 'w-3 h-3',
			spinner: false
		};
	}
	// Fallback: task has run before but status is null/unrecognized (legacy data)
	if (task.last_run) {
		return {
			icon: faCheck,
			colorClass: 'text-[var(--dash-success)]',
			iconSize: 'w-3 h-3',
			spinner: false
		};
	}
	// Never run (idle or truly unknown)
	return {
		icon: faCircle,
		colorClass: 'text-[var(--dash-text-muted)]',
		iconSize: 'w-2 h-2',
		spinner: false
	};
}
