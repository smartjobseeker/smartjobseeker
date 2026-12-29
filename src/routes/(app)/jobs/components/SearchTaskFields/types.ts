/**
 * What the settings half of an import task's page is given.
 */
import type { Snippet } from 'svelte';
import type { TimeFormat } from '#lib/format-date.ts';
import type { SignInState } from '#lib/import-tasks/sign-in.ts';

/**
 * The fields of a `search_tasks` row this component reads.
 *
 * Named rather than `any` so a caller passing a row that is missing one —
 * a query with a `columns` list, say — hears about it here instead of
 * rendering a control with no value in it.
 */
export interface SearchTaskFieldsRow {
	max_jobs?: number | null;
	platform_id?: number | null;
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
		/** A run signs in before it opens the jobs. */
		sign_in_first?: boolean;
		/** `feed`: the run queries the ATS corpus; no browser, device or sign-in. */
		fetch_mode?: string | null;
	} | null;
}

export interface SearchTaskFieldsProps {
	localBrowserAllowed: boolean;
	serverBrowserProvider: string;
	searchTask?: SearchTaskFieldsRow | null;
	searchTaskId?: number;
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
	/** Where the site's emailed codes can be forwarded. Null for a site that sent none. */
	verificationEmailAddress?: string | null;
	userTimezone?: string;
	timeFormat?: TimeFormat;
	/**
	 * Whether this user may write `job_platforms.login_page_url` for the
	 * task's platform. Computed server-side with the same rule the PATCH
	 * endpoint enforces, so the field cannot render and then 403.
	 */
	canEditSignInPage?: boolean;
	/** What was last found on the device a run would use. */
	signInState?: SignInState;
	/**
	 * Opens the site in the task's own browser so the user can sign in there.
	 * Null when that browser cannot be opened from here.
	 */
	onSignIn?: (() => void) | null;
	/** Opens the site in that browser without an import. Null when it cannot be opened from here. */
	onOpenBrowser?: (() => void) | null;
	/** True while that request is in flight. */
	signingIn?: boolean;
	/** Shown under the sign-in button: what came of pressing it, when the browser did not open. */
	belowSignIn?: Snippet;
	/** The device runs the desktop app, whose browser only opens from the app itself. */
	desktopApp?: boolean;
	/** Staff flag — unlocks the per-action debug screenshots toggle. */
	isStaff?: boolean;
}
