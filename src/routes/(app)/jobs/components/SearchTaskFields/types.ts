/**
 * What the settings half of an import task's page is given.
 */
import type { TimeFormat } from '#lib/format-date.ts';

/**
 * The fields of a `search_tasks` row this component reads.
 *
 * Named rather than `any` so a caller passing a row that is missing one —
 * a query with a `columns` list, say — hears about it here instead of
 * rendering a control with no value in it.
 */
export interface SearchTaskFieldsRow {
	search_term?: string | null;
	search_location?: string | null;
	max_jobs?: number | null;
	platform_id?: number | null;
	platform_credential_id?: number | null;
	login_mode?: string | null;
	browser_provider?: string | null;
	keep_minimized?: boolean | null;
	debug_screenshots?: boolean | null;
	skip_existing?: boolean | null;
	skip_first?: number | null;
	stop_after_duplicates?: number | null;
	schedule_interval_hours?: number | null;
	schedule_preferred_hour?: number | null;
	sjsbrowser_api_key?: number | null;
	job_platform?: {
		id?: number;
		name?: string | null;
		url?: string | null;
		login_page_url?: string | null;
		/** `feed`: the run queries the ATS corpus; no browser, device or sign-in. */
		fetch_mode?: string | null;
	} | null;
}

export interface SearchTaskFieldsProps {
	localBrowserAllowed: boolean;
	serverBrowserProvider: string;
	searchTask?: SearchTaskFieldsRow | null;
	searchTaskId?: number;
	profileId?: number;
	platformCredentials?: Array<{
		id: number;
		username: string | null;
		shared?: boolean;
		owner_user_id?: string | null;
		owner_label?: string | null;
	}>;
	uiPreferences?: Record<string, unknown>;
	desktopConnected?: boolean | null;
	preferredDevice?: {
		apiKeyId: number;
		apiKeyName: string;
		isShared: boolean;
		ownerLabel: string | null;
	} | null;
	devices?: Array<{
		apiKeyId: number;
		apiKeyName: string;
		connected: boolean;
		owner_user_id?: string | null;
	}>;
	verificationEmailAddress?: string | null;
	userTimezone?: string;
	timeFormat?: TimeFormat;
	/** When true, hide the Search URL + Search Term inputs. The parent
	 *  page is rendering a SourceEditor that owns those fields, so we
	 *  don't show them here to avoid duplication. */
	hideSourceFields?: boolean;
	/**
	 * Whether this user may write `job_platforms.login_page_url` for the
	 * task's platform. Computed server-side with the same rule the PATCH
	 * endpoint enforces, so the field cannot render and then 403.
	 */
	canEditSignInPage?: boolean;
	/**
	 * Open the site in the task's own browser so the user can sign in by
	 * hand. Only the tunnel provider can do this outside a run, so the
	 * parent passes null when the button would not work and the section
	 * explains the alternative instead of offering a dead control.
	 */
	onSignInNow?: (() => void) | null;
	/** True while that request is in flight. */
	signingInNow?: boolean;
	/** Staff flag — unlocks the per-action debug screenshots toggle. */
	isStaff?: boolean;
}
