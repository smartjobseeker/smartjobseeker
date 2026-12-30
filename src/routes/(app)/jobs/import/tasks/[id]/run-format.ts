/** The runs of an import task as the page's parts read them, and how each piece is worded and coloured. */
import { faCheck, faCog, faExclamationTriangle, faTimes } from '@fortawesome/free-solid-svg-icons';
import type { FilterOutcome } from '#lib/import-tasks/filter-outcome.ts';
import { formatSalaryRange } from '#lib/format.ts';
import { formatDateTime, type TimeFormat } from '#lib/format-date.ts';

export interface RunSettings {
	max_jobs?: number | null;
	skip_existing?: boolean;
	skip_first?: number | null;
	stop_after_duplicates?: number | null;
	browser_provider?: string | null;
}

export interface Run {
	id: number;
	status: string;
	started_at: string;
	finished_at: string | null;
	jobs_found: number | null;
	error_message: string | null;
	/** One of FAILURE_KINDS, on a run that failed. */
	failure_kind?: string | null;
	/** Which filters it could set on the site; null when it filled in no form. */
	filter_outcome?: FilterOutcome | null;
	triggered_by: string;
	settings: RunSettings | null;
}

export interface LogEntry {
	id: number;
	level: string;
	message: string;
	timestamp: string;
	/** Filename of a debug screenshot attached to this log row. */
	screenshot_path?: string | null;
}

export interface JobDetails {
	id: number;
	title: string | null;
	company: string | null;
	office_location: string | null;
	salary_min: number | null;
	salary_max: number | null;
	salary_currency: string | null;
	salary_period: string | null;
	job_types: string[] | null;
	experience_levels: string[] | null;
	work_location: string[] | null;
	skills_required: string[] | null;
	skills_preferred: string[] | null;
	job_description: string | null;
	source_url: string | null;
	job_platform: { name: string } | null;
	/** The run-items endpoint selects both; they arrive serialized. */
	date_posted: string | null;
	date_created: string | null;
}

export interface RunItem {
	id: number;
	position: number;
	title: string | null;
	company: string | null;
	location: string | null;
	source_url: string | null;
	status: string;
	status_message: string | null;
	job_id: number | null;
	was_created: boolean | null;
	job: JobDetails | null;
	match: {
		score: number;
		matched_skills?: string[] | null;
		matched_skill_details?: unknown;
		adjacent_skills?: unknown;
	} | null;
}

export interface RunItemsData {
	items: RunItem[];
	stats: {
		total: number;
		pending: number;
		processing: number;
		completed: number;
		skipped: number;
		error: number;
		new: number;
		existing: number;
	};
}

/** How this user reads times: their clock and their timezone. */
export interface TimeStyle {
	tf: TimeFormat;
	tz: string | undefined;
}

export function formatRunTime(date: Date | string | null, { tf, tz }: TimeStyle): string {
	return formatDateTime(date, tf, {
		timezone: tz || null,
		fallback: 'Never'
	});
}

export function relativeTime(date: Date | string | null, time: TimeStyle): string {
	if (!date) return '';
	const d = typeof date === 'string' ? new Date(date) : date;
	const now = new Date();
	const diffMs = now.getTime() - d.getTime();
	const diffMins = Math.floor(diffMs / 60000);
	const diffHours = Math.floor(diffMs / 3600000);
	const diffDays = Math.floor(diffMs / 86400000);

	// A run that waits its turn on a device has its start ahead of it.
	if (diffMs < -60000) return `in ${Math.ceil(-diffMs / 60000)}m`;
	if (diffMins < 1) return 'Just now';
	if (diffMins < 60) return `${diffMins}m ago`;
	if (diffHours < 24) return `${diffHours}h ago`;
	if (diffDays < 7) return `${diffDays}d ago`;
	return formatRunTime(date, time);
}

/** How long until then: "in 5h 20m". */
export function timeUntil(date: Date | string): string {
	const diffMs = new Date(date).getTime() - Date.now();
	if (diffMs <= 0) return 'due now';
	const mins = Math.floor(diffMs / 60000);
	const hours = Math.floor(mins / 60);
	const days = Math.floor(hours / 24);
	if (days >= 1) return `in ${days}d ${hours % 24}h`;
	return hours > 0 ? `in ${hours}h ${mins % 60}m` : `in ${mins}m`;
}

export function getRunStatusColor(status: string): string {
	switch (status) {
		case 'success':
			return 'text-[var(--dash-success)]';
		case 'partial':
			return 'text-[var(--dash-warning)]';
		case 'error':
		case 'cancelled':
			return 'text-[var(--dash-error)]';
		case 'running':
		case 'queued':
			return 'text-[var(--dash-primary)]';
		case 'blocked':
			return 'text-[var(--dash-warning)]';
		default:
			return 'text-[var(--dash-text-secondary)]';
	}
}

/** How a run ended, in the words the status card uses. */
export function runStatusLabel(status: string): string {
	switch (status) {
		case 'success':
			return 'Completed';
		case 'partial':
			return 'Completed with issues';
		case 'error':
			return 'Failed';
		case 'blocked':
			return 'Waiting for you';
		default:
			return status.charAt(0).toUpperCase() + status.slice(1);
	}
}

export function startedBy(triggeredBy: string): string {
	if (triggeredBy === 'user') return 'Started by hand';
	return triggeredBy === 'scheduler' ? 'Started by the schedule' : `Started by ${triggeredBy}`;
}

export function getRunStatusIcon(status: string) {
	switch (status) {
		case 'success':
			return faCheck;
		case 'partial':
		case 'blocked':
			return faExclamationTriangle;
		case 'error':
		case 'cancelled':
			return faTimes;
		case 'running':
		case 'queued':
			// Spinner template branch renders <Spinner> instead of this icon —
			// returning faCog as a placeholder keeps the type as IconDefinition.
			return faCog;
		default:
			return faCog;
	}
}

export function getLogLevelColor(level: string): string {
	switch (level) {
		case 'error':
			return 'text-[var(--dash-error)]';
		case 'warn':
			return 'text-[var(--dash-warning)]';
		case 'info':
			return 'text-[var(--dash-text)]';
		case 'debug':
			return 'text-[var(--dash-text-muted)]';
		default:
			return 'text-[var(--dash-text-secondary)]';
	}
}

export function getLogLevelColorOnDark(level: string): string {
	switch (level) {
		case 'error':
			return 'text-red-400';
		case 'warn':
			return 'text-yellow-300';
		case 'info':
			return 'text-gray-100';
		case 'debug':
			return 'text-gray-400';
		default:
			return 'text-gray-300';
	}
}

export function formatSalary(
	min: number | null,
	max: number | null,
	currency: string | null,
	period: string | null
): string {
	const result = formatSalaryRange(min, max, currency, period);
	return result === 'Not specified' ? '' : result;
}

export function truncateText(text: string | null, maxLength: number): string {
	if (!text) return '';
	if (text.length <= maxLength) return text;
	return text.substring(0, maxLength) + '...';
}

export function getItemStatusBg(
	status: string,
	wasCreated?: boolean | null,
	skipExisting?: boolean
): string {
	// Lower opacity than the matched-skill pill (which uses full
	// dash-success-light) so the pill keeps contrast against the row.
	if (status === 'completed' && wasCreated === true) {
		return 'bg-[var(--dash-success-light)]/40';
	}
	if (status === 'completed' && wasCreated === false && skipExisting) {
		return 'bg-slate-500/10';
	}
	if (status === 'completed') {
		return 'bg-[var(--dash-success-light)]/40';
	}
	switch (status) {
		case 'processing':
			return 'bg-[var(--dash-primary-light)]';
		case 'pending':
			return 'bg-[var(--dash-bg)]';
		case 'skipped':
			return 'bg-[var(--dash-warning-light)]';
		case 'error':
			return 'bg-[var(--dash-error-light)]';
		default:
			return 'bg-[var(--dash-bg)]';
	}
}

/** The logs that are not in the list yet, by id. */
export function logsNotIn(existing: LogEntry[], logs: LogEntry[]): LogEntry[] {
	const existingIds = new Set(existing.map((l) => l.id));
	return logs.filter((l) => !existingIds.has(l.id));
}

const ACTIVE_RUN_STATUSES = ['running', 'queued', 'blocked', 'stopping'];

/** It can still change: one that is stopping saves the job it is at first. */
export const isUnderWay = (status: string): boolean => ACTIVE_RUN_STATUSES.includes(status);

/**
 * The run the status card shows: the active one, else the newest. It keeps the
 * one it has, until another goes live after that one ended.
 */
export function runToFeature(
	runs: Pick<Run, 'id' | 'status'>[],
	current: number | null
): number | null {
	const active = runs.find((r) => ACTIVE_RUN_STATUSES.includes(r.status));
	if (current === null) return active?.id ?? runs[0]?.id ?? null;
	const shown = runs.find((r) => r.id === current);
	// One that was just started is not in the list yet.
	if (!shown || !active || ACTIVE_RUN_STATUSES.includes(shown.status)) return current;
	return active.id;
}
