/**
 * What "signing in" means for an import task, in one place.
 *
 * The user signs in themselves, in the browser on their device, which keeps the
 * session for later runs; nothing here asks for an account or a password. What
 * the pages show is therefore what was found, not a setting: whether that
 * browser is signed in, as the last run saw it or the user said.
 *
 * Whether a run signs in before it opens the jobs belongs to the site
 * (`job_platforms.sign_in_first`), since it follows from how the site works.
 *
 * Pure and dependency-free, like its neighbours `readiness.ts` and
 * `failure-policy.ts`: it runs in the browser and on the server.
 */

export interface SignInSite {
	login_page_url?: string | null;
	sign_in_first?: boolean | null;
	/** `feed`: no browser, so nothing to sign in. */
	fetch_mode?: string | null;
}

/** Whether a run on this site signs in before it opens the jobs. */
export function signsInFirst(site: SignInSite | null | undefined): boolean {
	return !!site && site.fetch_mode !== 'feed' && !!site.sign_in_first && !!site.login_page_url;
}

/** What was last found on one device. */
export interface DeviceSignIn {
	/** The device, by its `api_keys.id`. */
	apiKeyId: number;
	signedIn: boolean;
}

/** Null: nothing has looked yet. */
export type SignInState = 'signed_in' | 'signed_out' | null;

/** For the device a run would use, or for any of them while that is not known. */
export function signInStateOn(
	deviceId: number | null,
	found: readonly DeviceSignIn[]
): SignInState {
	const there = deviceId === null ? found : found.filter((one) => one.apiKeyId === deviceId);
	if (there.length === 0) return null;
	return there.some((one) => one.signedIn) ? 'signed_in' : 'signed_out';
}

/** The task's sign-in row while it is folded. */
export function signInSummary(
	state: SignInState,
	signInFirst: boolean,
	deviceName?: string | null
): string {
	if (state === 'signed_in') return deviceName ? `Signed in on ${deviceName}` : 'Signed in';
	const said = state === 'signed_out' ? 'Not signed in' : 'Not checked yet';
	return signInFirst ? said : `${said} · optional`;
}

/** What signing in does on this site, for the open row. */
export function signInHelp(signInFirst: boolean, platformName?: string | null): string {
	const site = platformName?.trim() || 'This site';
	const what = signInFirst
		? `Imports from ${site} run signed in.`
		: `${site} shows its jobs to anyone, so signing in is up to you. If you do, it may show you more jobs, and ones that fit you better.`;
	return `${what} You sign in yourself, in the browser on your device, which stays signed in for later runs. Your password never leaves it.`;
}

/**
 * What the add form says about a site that is signed in to first. A statement
 * rather than a control: the task page, which is the very next screen, offers
 * the sign-in itself (`signInStep`).
 */
export function signInNoticeForNewTask(platformName?: string | null): string {
	const site = platformName?.trim() || 'This site';
	return `${site} asks you to sign in. Once the task is added, its page lets you do that before the first run, and your browser stays signed in after that.`;
}

/**
 * Whether to ask for a sign-in ahead of the next run: `now`, `after_device`
 * when a device has to be connected first, or null for no need to.
 *
 * It asks and never blocks: sessions expire, and what we know of them is only
 * what the last run found, so Start stays available either way.
 */
export type SignInStep = 'now' | 'after_device' | null;

export function signInStep(input: {
	/** Whether a run signs in before it opens the jobs (`signsInFirst`). */
	signInFirst: boolean;
	/** The task runs in the browser on the user's device. */
	usesDevice: boolean;
	/** The device it would run on: the task's own, else the one connected. */
	deviceId: number | null;
	deviceConnected: boolean;
	/** What was last found on this profile's devices. */
	found: readonly DeviceSignIn[];
}): SignInStep {
	if (!input.usesDevice || !input.signInFirst) return null;
	if (signInStateOn(input.deviceId, input.found) === 'signed_in') return null;
	return input.deviceConnected ? 'now' : 'after_device';
}

/** What the task's page says when `signInStep` asks for a sign-in. */
export function signInStepCopy(input: {
	platformName?: string | null;
	scheduled: boolean;
	/** The sign-in page was just opened for them. */
	opened: boolean;
	/** The device runs the desktop app, whose browser only opens from the app itself. */
	desktopApp?: boolean;
}): { title: string; detail: string } {
	const site = input.platformName?.trim() || 'this site';
	const title = `Sign in to ${site} to import jobs`;
	if (input.opened) {
		return {
			title,
			detail: `${site[0].toUpperCase()}${site.slice(1)}'s sign-in page is open in your browser. Once you're signed in there, start the import.`
		};
	}
	const otherwise = input.scheduled
		? "If you don't, a scheduled run fails at the sign-in page: it can't wait for you."
		: "If you don't, the run stops at the sign-in page and waits for you.";
	if (input.desktopApp) {
		return {
			title,
			detail: `Choose "Open Browser" in the desktop app and sign in to ${site} there. That browser stays signed in for later runs, and your password never leaves your device. ${otherwise}`
		};
	}
	return {
		title,
		detail: `Imports use the browser on your device, which stays signed in for later runs. Your password never leaves it. ${otherwise}`
	};
}

/**
 * Whether the task's page still has to explain a login block next to its
 * status. Not when the block is only a sign-in: `signInStep` asks for that at
 * the top of the page, with the button for it, and once it is done there is
 * nothing left to say. The other kinds have a cause the page names nowhere
 * else, and a task that was switched off has to say so.
 */
export function blockNoticeNeeded(input: {
	/** The task's `auth_block_kind`. */
	kind: string | null | undefined;
	switchedOff: boolean;
	/** The device is still being looked up, so `step` is not known yet. */
	checking: boolean;
	step: SignInStep;
	/** Other setup is open, which the page shows instead of `step`. */
	stepHidden: boolean;
	/** The device a run would use, or null when it uses none or none is known. */
	deviceId: number | null;
	found: readonly DeviceSignIn[];
}): boolean {
	if (!input.kind) return false;
	if (input.kind !== 'auth_password' || input.switchedOff) return true;
	if (input.checking) return false;
	if (input.step !== null) return input.stepHidden;
	// Another device being signed in says nothing about this task's runs.
	return input.deviceId === null || signInStateOn(input.deviceId, input.found) !== 'signed_in';
}
