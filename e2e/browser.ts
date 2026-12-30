/**
 * Browser E2E test fixture — connects to the dev Chrome container via CDP.
 *
 * Usage in tests:
 *   import { useBrowser, loginViaUI } from "./browser";
 *   const { page } = useBrowser();
 *
 * Each test suite gets an isolated BrowserContext (clean cookies/storage).
 * The CDP connection is shared across all suites in a test run.
 *
 * The Chrome container runs inside Docker. We resolve the app container's IP
 * via `docker compose exec` because Chrome may have HSTS cached for hostnames
 * like `app`, which would force HTTPS on an HTTP-only service.
 */

import { chromium, errors, type Browser, type BrowserContext, type Page } from 'patchright';
import { execSync } from 'child_process';
import { beforeAll, afterAll, afterEach, expect } from 'vitest';

const CDP_URL = process.env.SJS_CDP_URL || 'http://localhost:9222';

/** Resolve the app container's Docker IP so Chrome can reach it over HTTP. */
function resolveAppUrl(): string {
	if (process.env.SJS_BROWSER_URL) return process.env.SJS_BROWSER_URL;

	try {
		const ip = execSync("docker compose exec -T chrome getent hosts app | awk '{print $1}'", {
			cwd: process.env.SJS_CLOUD_DIR || `${process.cwd()}/..`,
			encoding: 'utf-8'
		}).trim();
		if (ip) return `http://${ip}:5173`;
	} catch {
		/* fall through */
	}

	return 'http://app:5173';
}

/**
 * Record what the app's Content Security Policy refuses on a page
 * (src/lib/server/net/content-security-policy.ts). Read from the browser's own
 * issue list over CDP rather than from the console, which this driver does
 * not report.
 */
async function watchPagePolicy(context: BrowserContext, page: Page, found: string[]) {
	const cdp = await context.newCDPSession(page);
	cdp.on('Audits.issueAdded', ({ issue }) => {
		if (issue.code !== 'ContentSecurityPolicyIssue') return;
		const details = issue.details.contentSecurityPolicyIssueDetails;
		found.push(
			`${details?.violatedDirective} refused ${details?.blockedURL ?? 'inline code'} on ${page.url()}`
		);
	});
	await cdp.send('Audits.enable');
}

/**
 * Record what a page throws, a rejected promise nobody handled included. Read
 * over CDP, because this driver never enables the events `pageerror` is made
 * of: a listener for it hears nothing (tried on 2026-12-28).
 */
async function watchPageErrors(context: BrowserContext, page: Page, found: string[]) {
	const cdp = await context.newCDPSession(page);
	cdp.on('Runtime.exceptionThrown', ({ exceptionDetails: details }) => {
		const text = details.exception?.description ?? details.text;
		// Vite's own reload socket, which the test browser may not reach.
		if (text.includes('/@vite/client')) return;
		found.push(text);
	});
	await cdp.send('Runtime.enable');
}

/** How long a page may take to go quiet. Well under a test's 30 seconds. */
const QUIET_MS = 10_000;

/**
 * Let `waitForLoadState('networkidle')` go on after a while instead of failing.
 *
 * Now and then the driver never hears the end of a request that Chrome made
 * twice around a navigation, and then the network never counts as quiet, on a
 * page that is complete (2026-12-29, twice in some 30 runs of one file). The wait is
 * only there to give the page time. What the test looks for next says whether
 * it loaded, so a page that did not still fails, on that.
 */
function goOnWhenNeverQuiet(page: Page) {
	const wait = page.waitForLoadState.bind(page);
	page.waitForLoadState = async (state, options) => {
		if (state !== 'networkidle') return wait(state, options);
		try {
			await wait(state, { timeout: QUIET_MS, ...options });
		} catch (err) {
			if (!(err instanceof errors.TimeoutError)) throw err;
		}
	};
}

let browser: Browser | null = null;
let appUrl: string | null = null;

async function connectBrowser(): Promise<Browser> {
	if (browser) return browser;
	browser = await chromium.connectOverCDP(CDP_URL);
	return browser;
}

/** Get the resolved app URL (available after first useBrowser() beforeAll runs). */
export function getAppUrl(): string {
	if (!appUrl) appUrl = resolveAppUrl();
	return appUrl;
}

/**
 * Test fixture: provides a fresh BrowserContext + Page per test suite.
 * Call at the top level of a describe() block.
 */
export function useBrowser() {
	let context: BrowserContext;
	let page: Page;
	const policyViolations: string[] = [];
	const pageErrors: string[] = [];

	beforeAll(async () => {
		const url = getAppUrl();
		const b = await connectBrowser();
		context = await b.newContext({
			baseURL: url,
			viewport: { width: 1280, height: 720 }
		});
		page = await context.newPage();
		goOnWhenNeverQuiet(page);
		await watchPagePolicy(context, page, policyViolations);
		await watchPageErrors(context, page, pageErrors);
		// A page a test opens itself (a link in a new tab) is watched too.
		context.on('page', (opened) => {
			if (opened === page) return;
			watchPagePolicy(context, opened, policyViolations).catch(() => {
				/* the page closed before it could be watched */
			});
		});
	});

	afterEach(async () => {
		page.removeAllListeners('dialog');
	});

	afterAll(async () => {
		await context?.close();
		// Anything the page policy refused while the suite ran: an inline script,
		// a host the policy does not name. The page often still works without
		// it, so nothing else here would notice.
		expect(policyViolations, 'Content Security Policy violations').toEqual([]);
	});

	return {
		get page() {
			return page;
		},
		get context() {
			return context;
		},
		/** What `page` has thrown so far. */
		pageErrors
	};
}

/**
 * Log into the app via the login form.
 * Navigates to /login, fills credentials, submits, and waits for dashboard.
 *
 * Retries the whole flow, because in dev the click can land before the client
 * JS has hydrated: the button is visible and enabled, so Playwright considers
 * it actionable, but no handler is attached yet and the click is a silent
 * no-op — no request is issued at all and the page just sits on /login until
 * waitForURL times out. It reproduced at roughly one login in five, and with a
 * login per describe block that was enough to fail a third of the suite. A
 * freshly recreated app container makes it likelier, since Vite is still
 * transforming modules on demand.
 */
export async function loginViaUI(
	page: Page,
	email = 'alex.morgan@example.com',
	password = 'testpassword123'
) {
	const ATTEMPTS = 3;
	for (let attempt = 1; attempt <= ATTEMPTS; attempt++) {
		await page.goto('/login');
		// Already signed in: /login sends a session on to the app, so there is
		// no form to fill. A second test in one browser used to wait 30 seconds
		// here for an #email field that was never coming.
		if (new URL(page.url()).pathname !== '/login') return acceptTerms(page);
		await page.locator('#email').fill(email);
		await page.locator('#password').fill(password);
		await page.getByRole('button', { name: 'Sign in' }).click();
		try {
			// Matched on the path: `/accept-terms?redirect=%2Fhome` also has
			// "home" in it, which let a login stuck on the terms count as done.
			await page.waitForURL((u) => ['/home', '/accept-terms'].includes(u.pathname), {
				timeout: 10000
			});
			await acceptTerms(page);
			return;
		} catch (err) {
			if (attempt === ATTEMPTS) {
				throw new Error(
					`Login did not reach the dashboard after ${ATTEMPTS} attempts ` +
						`(still at ${page.url()}). Original error: ${err}`,
					{ cause: err }
				);
			}
		}
	}
}

/**
 * Agree to the current terms when the app asks, as the account holder would.
 * Every app page sends an account to /accept-terms until it has accepted the
 * version in force, so a new version used to stop the whole suite at once.
 */
async function acceptTerms(page: Page) {
	if (new URL(page.url()).pathname !== '/accept-terms') {
		await page.goto('/home');
		if (new URL(page.url()).pathname !== '/accept-terms') return;
	}
	await page.getByRole('checkbox').check();
	await page.getByRole('button', { name: 'Continue' }).click();
	await page.waitForURL((u) => u.pathname === '/home', { timeout: 10000 });
}

/**
 * Commit the version chosen in "Use a general version".
 *
 * The commit button is labelled
 * `{recorded ? 'Save' : 'Set'}{pickedHasPdf ? '' : ' & make the PDF'}` in
 * VersionPicker.svelte, so it answers to a plain "Set" only while the picked
 * version already has a rendered PDF. Pick one that does not — the normal case,
 * since the button's whole job there is to offer the render — and an exact
 * `/^Set$/` stops matching. That is what hung seven resume tests on a button
 * sitting right there under a different name, so match the family instead.
 *
 * Clicking may then start that render, which is not an in-flight request the
 * whole time and so can slip past `networkidle`; wait for the button to stop
 * saying it is working before treating the write as done.
 */
export async function commitPickedVersion(page: Page) {
	await page.getByRole('button', { name: /^(Set|Save)( & make the PDF)?$/ }).click();
	await page
		.getByRole('button', { name: /^(Making the PDF…|Saving…)$/ })
		.waitFor({ state: 'detached', timeout: 60000 })
		.catch(() => {
			/* already finished before we looked — the common case */
		});
	await page.waitForLoadState('networkidle');
}
