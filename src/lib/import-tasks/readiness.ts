/**
 * Import-task readiness — the single source of truth for "can this import task
 * actually run?".
 *
 * Auto-import generates tasks the moment a profile is created, but a freshly
 * generated task often can't run yet: it may need a connected browser device,
 * or a platform and a search page to run against. This module
 * computes the unmet requirements ("blockers") from plain task + platform data
 * so the run endpoint can refuse to start, and the UI can tell the user exactly
 * what to fix.
 *
 * Pure and dependency-free on purpose: the same function runs server-side (the
 * authoritative gate in the run endpoint) and client-side (the detail-page
 * banner + overview-list badge), guaranteeing the UI never disagrees with what
 * the server enforces.
 */

import { PLATFORM_PAUSED } from '../job-platforms/taxonomy';

export type ImportTaskBlockerKey =
	'platform' | 'paused' | 'browser_import' | 'search_url' | 'device';

export interface ImportTaskBlocker {
	key: ImportTaskBlockerKey;
	/** Short label for the icon tooltip / list heading. */
	title: string;
	/** One sentence: what's wrong and how to fix it. */
	detail: string;
}

export interface ImportTaskReadinessInput {
	platformId: number | null;
	/** Platform display name, for friendlier messages. */
	platformName?: string | null;
	/** The task's own pre-built search URL, if any (`search_tasks.search_url`). */
	taskSearchUrl: string | null;
	/** The platform's configured search entry page (`job_platforms.search_page_url`). */
	platformSearchPageUrl: string | null;
	/**
	 * The platform's base URL (`job_platforms.url`). Last-resort navigation
	 * target for curated-listing sites (SvelteJobs, X-Team) whose landing page
	 * *is* the job list, so there is no separate search entry page to configure.
	 * Optional so existing callers that predate the fallback still type-check.
	 */
	platformUrl?: string | null;
	/**
	 * The platform's login page (`job_platforms.login_page_url`); null ⇒ public.
	 * Not a blocker on its own: a gated platform is signed in to by the user,
	 * in the browser, and the run stops to ask when the session has lapsed.
	 * Kept on the input because the UI's sign-in section reads it.
	 */
	platformLoginPageUrl: string | null;
	/** `search_tasks.browser_provider`; null ⇒ use the server default. */
	browserProvider: string | null;
	/** Server default provider (`config.browserProvider`), for the null case. */
	serverBrowserProvider: string;
	/**
	 * Whether a usable browser device is connected for this task. Only consulted
	 * when the effective provider needs one (tunnel). Callers resolve this from
	 * live tunnel status (the task's pinned device, or the user's preferred one).
	 */
	deviceConnected: boolean;
	/**
	 * Whether the task names the device it runs on. One that names none runs on
	 * whichever of the user's own is connected. A shared one has to be named.
	 */
	deviceChosen: boolean;
	/** That device's name, so the message can say which one is off. */
	deviceName?: string | null;
	/**
	 * That device is somebody else's and runs its owner's imports only, since it
	 * can't keep other people's out of the owner's network (SEC-077).
	 */
	deviceOwnerOnly?: boolean;
	/** Another device that is connected, which the task could run on instead. */
	otherDeviceName?: string | null;
	/**
	 * `job_platforms.fetch_mode`. A `feed` platform's run queries the ATS corpus
	 * on the worker (planning/ATS-FEEDS.md): no browser, no device, no sign-in,
	 * so none of those blockers apply to it.
	 */
	fetchMode?: string | null;
	/**
	 * `job_platforms.status`. `paused` is a board we have stopped reading, so
	 * none of its tasks run (`#lib/job-platforms/taxonomy.ts`).
	 */
	platformStatus?: string | null;
	/**
	 * Whether this install can import through a browser at all
	 * (`config.browserImport`). Without it only a `feed` platform's task runs.
	 * Left out means yes, for callers that have no install to ask.
	 */
	browserImportAvailable?: boolean;
}

/**
 * Browser providers a *task* may name. `null` means "use the server default".
 *
 * Keeping the task-level vocabulary to what the UI offers means an unknown
 * string is a bug or tampering, and either way should not reach the column.
 * "local" is the dev Docker Chrome and is further gated by
 * SJS_LOCAL_BROWSER_ALLOWED wherever a task is written.
 */
export const TASK_BROWSER_PROVIDERS = ['local', 'tunnel'] as const;
export type TaskBrowserProvider = (typeof TASK_BROWSER_PROVIDERS)[number];

export function isTaskBrowserProvider(value: unknown): value is TaskBrowserProvider {
	return typeof value === 'string' && (TASK_BROWSER_PROVIDERS as readonly string[]).includes(value);
}

/**
 * Does the effective browser provider require the user to supply their own
 * connected device? Only the tunnel (desktop / self-hosted) provider does;
 * "local" runs server-side.
 */
export function providerRequiresDevice(
	browserProvider: string | null,
	serverBrowserProvider: string
): boolean {
	const effective = browserProvider || serverBrowserProvider;
	return effective === 'tunnel';
}

/**
 * Where an import starts, in precedence order: the task's own URL (one the user
 * pasted, which wins over any form-fill), the platform's search page that the
 * form-fill flow drives, else the platform's base URL, because a curated-listing
 * site's landing page *is* the job list.
 *
 * The readiness check, the Run button and the scheduler all ask this: a task the
 * UI calls runnable but the worker then skips is worse than one that never
 * offered to run.
 */
export function importStartUrl(input: {
	taskSearchUrl: string | null;
	platformSearchPageUrl?: string | null;
	platformUrl?: string | null;
}): string | null {
	return input.taskSearchUrl || input.platformSearchPageUrl || input.platformUrl || null;
}

/** The task names no device and none of the user's own is connected. */
function noDevice({ otherDeviceName }: ImportTaskReadinessInput): ImportTaskBlocker {
	return {
		key: 'device',
		title: 'No browser device connected',
		detail:
			'This import runs on your own browser. Connect the desktop app or a self-hosted device, and it runs there. ' +
			(otherDeviceName
				? `Or choose ${otherDeviceName} on the task's page: a device that is shared with you runs only the tasks you choose it for.`
				: "A device that is shared with you runs only the tasks you choose it for, on the task's page.")
	};
}

/** The task names a shared device that runs its owner's imports only. */
function ownersDevice({ deviceName }: ImportTaskReadinessInput): ImportTaskBlocker {
	return {
		key: 'device',
		title: `${deviceName || "This task's device"} runs only its owner's imports`,
		detail: `${deviceName || 'The device this task is set to'} is shared with you, but it can't keep other people's imports out of its owner's home network. Its owner has to update it, or share a Docker device instead of the desktop app. Until then, choose another device on the task's page.`
	};
}

/**
 * The task names a device and that one is off. It says which: "no device
 * connected" reads as wrong to someone who has another one connected.
 */
function chosenDeviceOffline(input: ImportTaskReadinessInput): ImportTaskBlocker {
	const { deviceName, otherDeviceName } = input;
	const other = otherDeviceName ? ` ${otherDeviceName} is connected.` : '';
	return {
		key: 'device',
		title: deviceName ? `${deviceName} is not connected` : "This task's device is not connected",
		detail: `This task is set to run on ${deviceName || 'a device that is off'}. Turn it on, or choose another device on the task's page.${other}`
	};
}

/**
 * The unmet requirements that prevent this task from running, in fix-priority
 * order. Empty array ⇒ the task is runnable.
 */
export function computeImportTaskBlockers(input: ImportTaskReadinessInput): ImportTaskBlocker[] {
	const blockers: ImportTaskBlocker[] = [];

	if (!input.platformId) {
		blockers.push({
			key: 'platform',
			title: 'No platform selected',
			detail: 'Choose the job platform this import should search.'
		});
		// Without a platform the other checks have nothing to reason about.
		return blockers;
	}

	if (input.platformStatus === PLATFORM_PAUSED) {
		blockers.push({
			key: 'paused',
			title: 'Platform paused',
			detail: `${input.platformName || 'This platform'} is paused: Smart Job Seeker no longer searches it. Choose another platform for this import.`
		});
		// Nothing else about the task matters while the platform is off.
		return blockers;
	}

	if (input.fetchMode === 'feed') return blockers;

	if (input.browserImportAvailable === false) {
		blockers.push({
			key: 'browser_import',
			title: 'Browser import not installed',
			detail: `${input.platformName || 'This platform'} publishes no feed, so importing from it needs a browser, and this install has no browser import. Choose a platform that has a feed.`
		});
		// A search page or a device would not make it run.
		return blockers;
	}

	if (!importStartUrl(input)) {
		blockers.push({
			key: 'search_url',
			title: 'No search URL',
			detail:
				'This platform has no search page configured and the task has no search URL, so the import has nowhere to start.'
		});
	}

	if (
		providerRequiresDevice(input.browserProvider, input.serverBrowserProvider) &&
		!input.deviceConnected
	) {
		blockers.push(input.deviceChosen ? chosenDeviceOffline(input) : noDevice(input));
	} else if (
		providerRequiresDevice(input.browserProvider, input.serverBrowserProvider) &&
		input.deviceOwnerOnly
	) {
		blockers.push(ownersDevice(input));
	}

	// Signing in is never a blocker. A gated platform used to need a saved
	// login when the task signed in automatically; the server holds no
	// platform passwords any more (2026-11-14), so the user signs in once in
	// the browser and a run whose session has lapsed stops to ask (attended)
	// or fails with an auth tag that the auth-block policy notifies on.
	//
	// Also deliberately *not* a blocker: a task set to sign in on a platform
	// with no `login_page_url`. That combination does nothing at run time
	// (`handleLoginPhase` returns immediately), but `login_mode` defaults to
	// signing in at the column level, so every task ever created on a public
	// board carries it. The sign-in section says so where the setting is
	// edited instead — see `explainMissingSignInPage` in `sign-in.ts`.

	return blockers;
}

/** Convenience: true when the task has no unmet requirements. */
export function isImportTaskRunnable(input: ImportTaskReadinessInput): boolean {
	return computeImportTaskBlockers(input).length === 0;
}
