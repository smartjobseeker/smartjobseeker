import {
	faBan,
	faCheck,
	faCircle,
	faExclamationTriangle,
	faTimes
} from '@fortawesome/free-solid-svg-icons';
import type { IconDefinition } from '@fortawesome/free-solid-svg-icons';

interface SearchTaskStatusInput {
	status: string | null;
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

/** What the overview says about all of a profile's search tasks in one line. */
export interface SearchTaskSummary {
	total: number;
	active: number;
	/** The last run failed, and the task is still switched on. */
	failing: number;
	/** The run is stopped until the user does something, switched on or not. */
	blocked: number;
	/** The last run finished with something left undone, and the task is on. */
	partial: number;
}

export function summarizeSearchTasks(
	tasks: readonly { status: string | null; is_active: boolean }[]
): SearchTaskSummary {
	const active = tasks.filter((t) => t.is_active);
	return {
		total: tasks.length,
		active: active.length,
		failing: active.filter((t) => t.status === 'error').length,
		blocked: tasks.filter((t) => t.status === 'blocked').length,
		partial: active.filter((t) => t.status === 'partial').length
	};
}

export function getSearchTaskStatusIcon(task: SearchTaskStatusInput): SearchTaskStatusResult {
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
	if (task.status === 'success') {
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
	if (task.status === 'blocked' || task.status === 'partial') {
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
