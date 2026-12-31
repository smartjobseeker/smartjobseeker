/**
 * Machine-readable taxonomy for why a scrape run failed.
 *
 * The scraper has always *known* this — `classifyAuthBlock` distinguishes an
 * emailed login code from a CAPTCHA wall from a rejected password — but the
 * knowledge was immediately flattened into an English sentence in
 * `search_task_runs.error_message` and lost. Anything wanting to act on the
 * cause (auto-disable, back-off, support triage) had to substring-match prose
 * that exists to be read by humans, and would silently stop working the day
 * someone improved the wording.
 *
 * So the classifier now also emits one of these constants, stored alongside
 * the message. The message stays the thing users read; the kind is the thing
 * code branches on. Kinds are append-only — never renamed, never repurposed —
 * because historical rows carry them.
 *
 * Lives in oss rather than next to the scraper in the cloud tree, and outside
 * `#lib/server` rather than in it, because it has three readers in three
 * places: the scraper that writes kinds, the policy that reads them, and the
 * UI that has to explain one to a user. Same reasoning as its neighbour
 * `readiness.ts` — pure and dependency-free, so it can run anywhere.
 */

export const FAILURE_KINDS = [
	// --- Auth family: we reached the platform and could not get in. ---------
	/** Credentials accepted, the site wants more proof: emailed code, 2FA app,
	 *  SMS, "is this you?" device confirmation, security question. */
	'auth_verification',
	/** The platform rejected the account the run signed in with (unknown address). */
	'auth_credentials',
	/** A CAPTCHA / "prove you're human" wall stood in front of the login. */
	'auth_captcha',
	/** The account itself is limited, suspended, or flagged for unusual activity. */
	'auth_restricted',
	/** The platform demands acceptance of new terms before letting us through. */
	'auth_terms',
	/** The browser's own passkey / security-key dialog took the keyboard, so the
	 *  credentials never reached the form. Drawn outside the page, so no
	 *  amount of reading the DOM sees it — see the scraper's
	 *  `login/passkey.ts`. */
	'auth_passkey',
	/** Login failed and the page state didn't match any known pattern. */
	'auth_unknown',

	// --- Everything else ----------------------------------------------------
	/** The device that was supposed to run the browser never showed up: no
	 *  tunnel connection within the wait, or a socket that was already dead.
	 *  Distinct from `browser_disconnected`, which is a browser that *was*
	 *  there and went away mid-run, and from `platform_unreachable`, which is
	 *  about the far end. Only the user can fix this one, by bringing their
	 *  machine back — see AUTH_SETUP_FAILURE_KINDS' note on futility. */
	'device_unavailable',
	/** Network-level: the platform itself was unreachable. Note that runs
	 *  recorded before 2026-08-23 use this kind for device failures too — the
	 *  live classifier matched the word "connection" anywhere in the message,
	 *  and "Tunnel connection timeout" contains it. Every such run on dev and
	 *  preview whose logs still existed turned out to be a missing device, not
	 *  an unreachable platform. */
	'platform_unreachable',
	/** Our own automation threw — tunnel clickAt timeout, focus verification, IPC. */
	'automation_error',
	/** We got in but couldn't drive the search form. */
	'interaction_failed',
	/** Something took too long. */
	'timeout',
	/** The browser went away mid-run. */
	'browser_disconnected',
	/** The platform actively refused us (403 / access denied). */
	'access_denied',
	/** LLM provider quota, auth, or rate limit. */
	'llm_unavailable',
	/** Our infrastructure ended the run — worker restart, shutdown, queue reaper.
	 *  Says nothing about the task, so policies must ignore rather than count it. */
	'infrastructure',
	/** Terminal failure with no recognised cause. */
	'unknown',
	/** The device was connected but could not start Chrome when the run asked
	 *  it to (a missing library, no display, a broken Chrome download). Not
	 *  `device_unavailable`: the device answered, and bringing it online again
	 *  fixes nothing. Before this kind it fell through to `unknown`, and a user
	 *  whose own machine was the cause read "An unexpected error occurred". */
	'device_browser_failed',
	/** The sign-in page asks for a password. No password is stored for a job
	 *  site, so a run stops at the box: the user types it in the browser, and
	 *  the browser stays signed in for the runs after. An auth kind, listed
	 *  last because kinds are append-only. Before it, these runs were
	 *  `auth_unknown` and the notification said the cause could not be read
	 *  from the page. */
	'auth_password',
	/** The task has search words and the site shows no box to type them in
	 *  (Wellfound once signed in: a role to pick and a "Filters" panel). Not
	 *  `interaction_failed`: nothing went wrong that a second try could get
	 *  right, and the way out is a task without search words. */
	'no_search_box',
	/** The task is set to a device somebody shares, and that device runs its
	 *  owner's imports only: the desktop app and older images can't keep other
	 *  people's out of the owner's network (SEC-077). A person has to choose
	 *  another device, or its owner to update it. */
	'device_owner_only',
	/** The run finished, but could not read most of the jobs it opened
	 *  (`unread-jobs.ts`). The one kind on a run that ended `partial`: the jobs
	 *  it did read are kept. */
	'jobs_unreadable'
] as const;

export type FailureKind = (typeof FAILURE_KINDS)[number];

/**
 * The failures a human can fix, but only by interacting with the platform
 * once — logging in by hand, completing a device check, answering a security
 * question, accepting terms, correcting the account's email address.
 *
 * What unites them is not severity, it's futility: no amount of retrying
 * unattended will clear one. That is exactly the condition under which
 * re-running a schedule forever is pure waste, so this set is what
 * {@link decideAutoDisable} arms on.
 */
export const AUTH_SETUP_FAILURE_KINDS: readonly FailureKind[] = [
	'auth_verification',
	'auth_credentials',
	'auth_captcha',
	'auth_restricted',
	'auth_terms',
	'auth_passkey',
	'auth_password',
	'auth_unknown'
];

/** True for failures that need a one-off human interaction with the platform. */
export function isAuthSetupFailure(kind: FailureKind | null | undefined): boolean {
	return kind != null && AUTH_SETUP_FAILURE_KINDS.includes(kind);
}

/**
 * Every failure a scheduled run cannot clear by trying again.
 *
 * A superset of {@link AUTH_SETUP_FAILURE_KINDS}, and the set the back-off
 * policy actually arms on. The auth family was the first member and named the
 * original list, but the property that made it worth acting on was never
 * "authentication" — it was futility: retrying unattended cannot succeed, so
 * every scheduled retry is pure waste and the only fix is a person doing
 * something once.
 *
 * A device that never connected has exactly that shape. It differs from an
 * auth block only in *what* the person has to do — bring a machine back rather
 * than complete a login — which is a difference in copy, not in policy.
 *
 * Deliberately NOT including `platform_unreachable`: a platform that was down
 * is the case where retrying is precisely the right answer.
 */
export const HUMAN_INTERVENTION_FAILURE_KINDS: readonly FailureKind[] = [
	...AUTH_SETUP_FAILURE_KINDS,
	'device_unavailable',
	'device_owner_only'
];

/** True for failures no unattended retry can clear. */
export function needsHumanIntervention(kind: FailureKind | null | undefined): boolean {
	return kind != null && HUMAN_INTERVENTION_FAILURE_KINDS.includes(kind);
}

/**
 * True for failures caused by our own infrastructure rather than by the task.
 *
 * A worker restart tells you nothing about whether the task's login works, so
 * these neither count toward a failure streak nor clear one — the policy skips
 * them entirely.
 */
export function isInfrastructureFailure(kind: FailureKind | null | undefined): boolean {
	return kind === 'infrastructure';
}

/**
 * Phrases in a login *reason* that mean "the password we have stored is
 * wrong", as opposed to a verification step, a lock-out, or a page we failed
 * to read.
 *
 * Deliberately specific rather than a bare "password" match: the reason
 * "No password field found" describes a login page that never rendered, and
 * reading it as a rejected password would send the user to change a password
 * that is perfectly fine. (It did, until a test caught it.)
 *
 * Lives here so the live classifier in the cloud tree and the historical one
 * below share one list. Two copies of a list that must agree is how they stop
 * agreeing.
 */
export const CREDENTIAL_REASON_PHRASES: readonly string[] = [
	'invalid password',
	'incorrect password',
	'wrong password',
	'invalid credentials',
	'incorrect credentials',
	'account not found',
	'user not found',
	'no account found',
	'email or password',
	'username or password',
	'verify your credentials',
	'password field was cleared',
	'credentials may be incorrect'
];

/** True if a login reason means the platform rejected the account itself. */
export function isCredentialReason(reason: string): boolean {
	const lower = reason.toLowerCase();
	return CREDENTIAL_REASON_PHRASES.some((p) => lower.includes(p));
}

/** Narrow an arbitrary string (e.g. a DB column) to a known kind, else null. */
export function toFailureKind(value: string | null | undefined): FailureKind | null {
	if (!value) return null;
	return (FAILURE_KINDS as readonly string[]).includes(value) ? (value as FailureKind) : null;
}

/**
 * Recover a kind from the `error_message` of a run written before the
 * `failure_kind` column existed.
 *
 * This is the string-matching that the column exists to abolish, and it lives
 * here rather than in the classifier so nothing new is ever tempted to call
 * it: its only job is `scripts/backfill-failure-kinds.ts`, so an install has
 * usable history the day the feature ships instead of three scheduled runs
 * later. The literals are copies of the cloud tree's `ERROR_MESSAGES` and the
 * auth reasons as they were written into these rows — historical text, frozen
 * by having already been persisted, so it will not drift the way live
 * matching would.
 *
 * Returns null when the message matches nothing, which is the honest answer:
 * a run whose cause we can't recover should stay unclassified rather than be
 * guessed into `unknown` and look like a real classification.
 */
export function classifyLegacyErrorMessage(message: string | null | undefined): FailureKind | null {
	if (!message) return null;
	const m = message.toLowerCase();

	// Infrastructure first — these strings are written by the worker's
	// reapers, and some of them also contain words the branches below match.
	if (
		m.startsWith('worker restarted') ||
		m.startsWith('worker shutdown') ||
		m.startsWith('stuck in queue') ||
		m.startsWith('stop timed out')
	) {
		return 'infrastructure';
	}

	if (m.startsWith('platform login failed') || m.startsWith('login failed')) {
		const reason = message.split('—').slice(1).join('—').trim().toLowerCase();
		if (!reason) return 'auth_unknown';
		if (reason.startsWith('automation error during login')) return 'automation_error';
		if (isCredentialReason(reason)) return 'auth_credentials';
		if (
			reason.startsWith('security-question') ||
			reason.startsWith('email verification required') ||
			reason.startsWith('two-factor authentication') ||
			reason.startsWith('phone/sms verification')
		) {
			return 'auth_verification';
		}
		if (reason.startsWith('captcha or human verification')) return 'auth_captcha';
		if (reason.startsWith('account restricted')) return 'auth_restricted';
		if (reason.startsWith('terms of service')) return 'auth_terms';
		return 'auth_unknown';
	}

	// Device failures, before the connection branch below — which is exactly
	// the ordering the live classifier lacked. Note what this can and cannot
	// recover: a run whose stored message is the *rendered* sentence "Could
	// not connect to platform" is indistinguishable from a genuine platform
	// outage by message alone, so those rows stay where they are. Only the
	// messages that survived unrendered can be moved.
	if (
		m.startsWith('tunnel connection timeout') ||
		m.startsWith('tunnel device connection is not open')
	) {
		return 'device_unavailable';
	}
	if (m.startsWith('could not connect to platform')) return 'platform_unreachable';
	if (m.startsWith('local browser disconnected')) return 'browser_disconnected';
	if (m.startsWith('platform access denied')) return 'access_denied';
	if (m.startsWith('could not fill the search form')) return 'interaction_failed';
	if (m.startsWith('request timed out')) return 'timeout';
	// The worker's own watchdog. Its message guesses — "(likely a dead tunnel)"
	// — and an earlier version of this function believed it, mapping these to
	// `device_unavailable`. Run 1228 shows the guess is wrong at least
	// sometimes: it fired while the scrape was healthily on job 35 of 100 with
	// a live tunnel, having simply taken longer than the 20-minute cap. What
	// is actually known is that it took too long, so that is what it says.
	if (m.includes('scraper timed out')) return 'timeout';
	if (m.startsWith('ai service')) return 'llm_unavailable';
	// Assertion failures out of Patchright/CDP were written before the live
	// classifier had a branch for them, so they landed under the generic
	// message. Recovered here as tooling errors, which is what they are.
	if (m.includes('assertion error')) return 'automation_error';
	if (m.startsWith('an unexpected error occurred')) return 'unknown';
	return null;
}
