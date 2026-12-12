import type { ExportedSalarySettings } from './types';

export interface SettingsExportData {
	version: '1.0';
	exported_at: string;
	scope: 'settings';
	search_tasks?: ExportedSearchTask[];
	match_config?: ExportedMatchConfig;
	email_digest?: ExportedEmailDigest;
	salary?: ExportedSalary;
	directives?: ExportedDirective[];
}

export interface ExportedSearchTask {
	// FK targets travel by platform key (job_platforms.key is unique).
	// On import, platform_profile_id is auto-linked from the target profile's
	// existing credential for that platform (a profile has at most one
	// platform_profile per platform), or left null if none is configured.
	platform_key: string | null;

	search_url: string | null;
	navigation_type: string | null;
	stripped_html: string | null;
	is_active: boolean;
	max_jobs: number | null;
	browser_provider: string | null;
	search_term: string | null;
	skip_existing: boolean;
	skip_first: number | null;
	stop_after_duplicates: number | null;
	keep_minimized: boolean | null;
	ui_preferences: unknown;
	note: string | null;
	schedule_interval_hours: number | null;
	schedule_preferred_hour: number | null;
	login_mode: string;
	search_location: string | null;
	/** Added with the place picker; a file from before it has none. */
	search_places?: unknown;
	search_remote_anywhere?: boolean;
	search_filters: Record<string, string | string[]>;
	debug_screenshots: boolean;
}

export interface ExportedMatchConfig {
	name: string | null;
	job_types: unknown;
	experience_levels: unknown;
	work_location: unknown;
	/** Texts typed before the picker that are not a place yet. */
	locations: unknown;
	/** Preferred Locations as picked. Absent in files exported before 2026-11-13. */
	places?: unknown;
	// Files exported before 2026-12-12 also carry `match_community_jobs` and
	// `community_max_age_days`, a setting that is gone. They are ignored.
	remote_only: boolean;
	/** Absent in files exported before the pay setting existed. */
	hide_below_ask?: boolean;
	below_ask_tolerance_pct?: number;
	/** Absent in files exported before corpus picks existed. */
	corpus_picks_enabled?: boolean;
	corpus_picks_per_day?: number;
	/** Absent in files exported before it existed. */
	remote_abroad?: boolean;
}

export interface ExportedEmailDigest {
	enabled: boolean;
	frequency_days: number | null;
	min_score: number | null;
	preferred_hour: number | null;
	send_to: string | null;
}

/** The same asks a full export carries; see `ExportedSalarySettings`. */
export type ExportedSalary = ExportedSalarySettings;

/**
 * One live standing directive. The history is not carried: it is the trail of
 * how they got here on the old instance, and an import is a fresh start from
 * where they are.
 */
export interface ExportedDirective {
	topic: string;
	statement: string;
	/** ISO date they stated it, which the import keeps. */
	stated_at: string;
}
