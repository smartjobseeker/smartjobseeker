/**
 * Browser utilities for Playwright
 * Provides Chrome detection and browser context creation
 *
 * Uses persistent browser sessions, so sign-ins and cookies carry over
 * between runs as they do in any browser.
 */

import { existsSync } from 'fs';
import { type BrowserContext, chromium } from 'patchright';
import { config } from '#lib/server/config.ts';
import { createSlots } from '#lib/server/utils/slots.ts';

// Chrome installation paths to check (Linux)
const CHROME_PATHS = [
	'/usr/bin/google-chrome-stable',
	'/usr/bin/google-chrome',
	'/opt/google/chrome/chrome',
	'/usr/bin/chromium-browser',
	'/usr/bin/chromium'
];

/**
 * How many browsers run at once in this process; the rest wait (SEC-006). Each
 * is a few hundred MB, on a machine that also runs the worker and the database.
 */
const MAX_BROWSERS = 2;

/**
 * How many one person may have waiting. Someone clicking through a resume gets
 * nowhere near it, since a print of the same document waits only once
 * (generate-version-pdfs.ts); a loop of requests is refused from here on.
 */
const MAX_WAITING = 20;
const browserSlots = createSlots(MAX_BROWSERS, { maxWaiting: MAX_WAITING });

/**
 * How long one browser may keep its slot. A document prints in seconds, so one
 * still open after this hangs, and would keep everyone after it waiting.
 */
const MAX_BROWSER_MS = 5 * 60 * 1000;

export interface BrowserLaunchOptions {
	/** The user it is for. People take turns when there is a line. */
	owner: string;
	headless?: boolean;
	args?: string[];
	viewport?: { width: number; height: number } | null;
}

/**
 * Find Google Chrome executable path
 * Priority: ENV var > known paths > undefined (fallback to Playwright's bundled Chromium)
 */
export function findChromeExecutable(): string | undefined {
	// 1. Check config override
	if (config.chromePath) {
		if (existsSync(config.chromePath)) {
			console.log(`✅ Using Chrome from config: ${config.chromePath}`);
			return config.chromePath;
		} else {
			console.warn(`⚠️  SJS_CHROME_PATH not found: ${config.chromePath}`);
		}
	}

	// 2. Check known Chrome installation paths
	for (const path of CHROME_PATHS) {
		if (existsSync(path)) {
			console.log(`✅ Using Chrome: ${path}`);
			return path;
		}
	}

	// 3. Not found - fallback to bundled Chromium
	console.warn('⚠️  Google Chrome not found. Using Playwright bundled Chromium.');
	console.warn('   For better compatibility, install Chrome:');
	console.warn('   Ubuntu/Debian: sudo apt install google-chrome-stable');
	console.warn('   Or set: export SJS_CHROME_PATH=/path/to/chrome');
	return undefined;
}

/**
 * Launch a browser and return a fresh context in it.
 *
 * The browser belongs to the context: closing the context closes the browser
 * too. Callers only ever see the context, so without this nothing could close
 * the browser, and every CV print, page-fit check and banner left its Chrome
 * running until the container restarted (20 of them, about 1 GB, on dev).
 *
 * Waits when `MAX_BROWSERS` are open, so a caller closes the one it has before
 * it asks for another. Rejects when `owner` has `MAX_WAITING` in line.
 */
export async function launchBrowser(options: BrowserLaunchOptions): Promise<BrowserContext> {
	const release = await browserSlots.take(options.owner);
	try {
		return await openBrowser(options, release);
	} catch (err) {
		release();
		throw err;
	}
}

/** The launch itself, in a slot that `release` gives back once Chrome is gone. */
async function openBrowser(
	options: BrowserLaunchOptions,
	release: () => void
): Promise<BrowserContext> {
	const executablePath = findChromeExecutable();

	console.log(`🚀 Launching browser...`);

	const viewport = options.headless ? { width: 1920, height: 1080 } : null;

	const browser = await chromium.launch({
		executablePath,
		headless: !!options.headless,
		args: options.args
	});

	let context: BrowserContext;
	try {
		context = await browser.newContext({ viewport });
	} catch (err) {
		await browser.close().catch(() => {});
		throw err;
	}

	// Await the browser inside close() itself, so a caller's
	// `await context.close()` returns once Chrome is gone.
	const closeContext = context.close.bind(context);
	const closeBrowser = async () => {
		clearTimeout(overdue);
		await browser.close().catch(() => {});
		release();
	};
	const overdue = setTimeout(() => {
		console.error(`[browser] still open after ${MAX_BROWSER_MS / 60_000} minutes, closing it`);
		void closeBrowser();
	}, MAX_BROWSER_MS);
	overdue.unref();
	context.close = async (closeOptions) => {
		try {
			await closeContext(closeOptions);
		} finally {
			await closeBrowser();
		}
	};

	console.log('✅ Browser context created successfully');
	return context;
}
