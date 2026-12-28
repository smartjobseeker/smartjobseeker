/**
 * Does the release that runs here work? Run in the app container after a
 * deploy, by cloud's `scripts/check-release.sh` (sjs-ops docs/DEPLOYMENT.md
 * § From dev to production).
 *
 * `/api/health` says that the database, Redis and the worker answer. It stays
 * green when a page throws, Chromium cannot start or a model key is missing,
 * and those are what this asks.
 *
 * Without a flag it changes nothing: public pages, the gates in front of the
 * private ones, a refused sign-in, one short call to each configured model
 * and one page printed to PDF. That is the form for production.
 *
 * `--full` also signs in. It opens a demo link of its own, which makes a
 * throwaway account from the demo template (a made-up person), loads every
 * page of the app as that account, prints its CV, and erases the account. It
 * writes to the database, so it is for dev and preview.
 *
 * Prints what it checked and never what a page said. Exits 1 when a check
 * failed.
 *
 *   node dist-scripts/check-release.mjs [--full]
 */

import { eq } from 'drizzle-orm';
import { config } from '#lib/server/config.ts';
import { dbDirect as db } from '#lib/server/db/index.ts';
import { demo_links, profiles, subscriptions, users } from '#lib/server/db/schema.ts';
import { eraseAccount } from '#lib/server/account/delete.ts';
import { ACTED_ON_AREAS, APP_AREAS } from '#lib/server/ai-chat/ability-manifest.ts';
import { launchBrowser } from '#lib/server/browser/utils.ts';
import { createDemoLink } from '#lib/server/demo/links.ts';
import { generateChatCompletionTracked } from '#lib/server/llm/index.ts';
import { completeProfilePdf } from '#lib/server/profile/complete-profile-pdf.ts';

const APP = 'http://localhost:5173';
const ORIGIN = process.env.SJS_APP_URL_HOST || APP;
const FULL = process.argv.includes('--full');
const PAGE_TIMEOUT_MS = 20_000;
/** Longer than a run takes; the worker shuts the account when it passes. */
const DEMO_TTL_SECONDS = 15 * 60;

const PUBLIC_PAGES = ['/', '/login', '/guide', '/pricing', '/privacy', '/terms', '/download'];
/** Where the app sends a request it will not serve: landing here is a failure. */
const TURNED_AWAY = ['/login', '/accept-terms', '/suspended', '/deletion-pending'];

// The app's own modules log as they work, and an error of theirs can quote
// what they worked on. Only the results belong here.
console.log = console.warn = console.error = () => {};
const say = (line: string) => process.stdout.write(`${line}\n`);

let failures = 0;

async function check(name: string, run: () => Promise<string | void>): Promise<boolean> {
	const started = Date.now();
	try {
		const detail = await run();
		const took = `${((Date.now() - started) / 1000).toFixed(1)}s`;
		say(`  ok    ${name} (${detail ? `${detail}, ` : ''}${took})`);
		return true;
	} catch (error) {
		failures++;
		const message = error instanceof Error ? error.message : String(error);
		say(`  FAIL  ${name}: ${message.split('\n')[0].slice(0, 200)}`);
		return false;
	}
}

function expect(condition: unknown, message: string): asserts condition {
	if (!condition) throw new Error(message);
}

function get(path: string, cookie = ''): Promise<Response> {
	return fetch(`${APP}${path}`, {
		headers: { Origin: ORIGIN, ...(cookie ? { Cookie: cookie } : {}) },
		redirect: 'manual',
		signal: AbortSignal.timeout(PAGE_TIMEOUT_MS)
	});
}

/** Load a page, following the app's own redirects, and hold it to a 200. */
async function loadPage(path: string, cookie = ''): Promise<void> {
	let at = path;
	for (let hop = 0; hop < 5; hop++) {
		const res = await get(at, cookie);
		const body = await res.text();
		const to = res.headers.get('location');
		if (res.status >= 300 && res.status < 400 && to) {
			// An absolute redirect names the public address; stay on this server.
			const next = new URL(to, `${APP}${at}`);
			expect(!TURNED_AWAY.includes(next.pathname), `${path} was sent to ${next.pathname}`);
			at = next.pathname + next.search;
			continue;
		}
		expect(res.status === 200, `${at} answered ${res.status}`);
		expect(body.includes('</html>'), `${at} is not a whole page`);
		return;
	}
	throw new Error(`${path} keeps redirecting`);
}

/** Load each page, a few at a time, and name every one that failed. */
async function loadPages(paths: string[], cookie = ''): Promise<string> {
	const queue = [...paths];
	const failed: string[] = [];
	const next = async () => {
		for (let path = queue.shift(); path; path = queue.shift()) {
			await loadPage(path, cookie).catch((e: Error) => failed.push(e.message));
		}
	};
	await Promise.all([next(), next(), next()]);
	expect(failed.length === 0, `${failed.length} of ${paths.length}: ${failed.join('; ')}`);
	return `${paths.length} pages`;
}

function expectPdf(pdf: Uint8Array): string {
	expect(Buffer.from(pdf.subarray(0, 5)).toString() === '%PDF-', 'the result is not a PDF');
	expect(pdf.length > 5_000, `the PDF is only ${pdf.length} bytes`);
	return `${Math.round(pdf.length / 1024)} KB`;
}

async function askModel(provider: string, model: string): Promise<string> {
	const { content } = await generateChatCompletionTracked(
		[{ role: 'user', content: 'Reply with the single word: ready' }],
		// Room for a model that thinks first; the answer itself is one word.
		{ provider, model, maxTokens: 2048, cache: false, promptKey: 'release_check' }
	);
	expect(/ready/i.test(content), 'it answered something else');
	return 'answered';
}

async function templateUserId(): Promise<string | null> {
	const template = await db.query.users.findFirst({
		where: eq(users.is_demo_template, true),
		columns: { id: true }
	});
	return template?.id ?? null;
}

/**
 * Erase the accounts of this script's demo links, and the links. They are the
 * ones the template account created: a person's links are created by an admin.
 * Run before as well as after, for what a run that was cut off left.
 */
async function eraseCheckAccounts(templateId: string): Promise<void> {
	const links = await db.query.demo_links.findMany({
		where: eq(demo_links.created_by, templateId),
		columns: { id: true, demo_user_id: true }
	});
	for (const link of links) {
		if (link.demo_user_id) {
			const user = await db.query.users.findFirst({
				where: eq(users.id, link.demo_user_id),
				columns: { is_demo: true }
			});
			// Never anything but a demo account, whatever the link says.
			if (user?.is_demo) {
				// A placeholder, not a purchase: no payment record to keep, and
				// nothing for the erasure to cancel at the payment provider.
				await db.delete(subscriptions).where(eq(subscriptions.user_id, link.demo_user_id));
				await eraseAccount(link.demo_user_id, { by: 'admin' });
			}
		}
		await db.delete(demo_links).where(eq(demo_links.id, link.id));
	}
}

async function checkSignedIn(templateId: string): Promise<void> {
	await eraseCheckAccounts(templateId);
	const link = await createDemoLink({
		createdBy: templateId,
		deviceApiKeyIds: [],
		ttlSeconds: DEMO_TTL_SECONDS,
		maxRuns: 0
	});

	try {
		let cookie = '';
		const signedIn = await check('sign in through a demo link', async () => {
			const res = await fetch(`${APP}/demo/${link.token}`, {
				redirect: 'manual',
				signal: AbortSignal.timeout(60_000)
			});
			cookie = res.headers
				.getSetCookie()
				.map((c) => c.split(';')[0])
				.join('; ');
			expect(res.status === 303, `the link answered ${res.status}`);
			expect(cookie.includes('session_token'), 'no session cookie came back');
		});
		if (!signedIn) return;

		const paths = [...ACTED_ON_AREAS, ...APP_AREAS].map((area) => area.path);
		await check('pages of the app', () => loadPages([...new Set(paths)], cookie));

		await check('CV to PDF', async () => {
			const minted = await db.query.demo_links.findFirst({
				where: eq(demo_links.id, link.id),
				columns: { demo_user_id: true }
			});
			expect(minted?.demo_user_id, 'the link has no account');
			const profile = await db.query.profiles.findFirst({
				where: eq(profiles.user_id, minted.demo_user_id),
				columns: { slug: true }
			});
			expect(profile?.slug, 'the account has no profile');
			return expectPdf(
				await completeProfilePdf({ slug: profile.slug, userId: minted.demo_user_id, locale: null })
			);
		});
	} finally {
		await check('erase the demo account', () => eraseCheckAccounts(templateId));
	}
}

async function main(): Promise<void> {
	await check('public pages', () => loadPages(PUBLIC_PAGES));

	await check('private pages ask for a sign-in', async () => {
		const page = await get('/home');
		expect(page.headers.get('location')?.includes('/login'), `/home answered ${page.status}`);
		const api = await get('/api/notifications');
		expect(api.status === 401, `/api/notifications answered ${api.status}`);
	});

	await check('a wrong password is refused', async () => {
		const res = await fetch(`${APP}/api/auth/sign-in/email`, {
			method: 'POST',
			headers: { 'Content-Type': 'application/json', Origin: ORIGIN },
			body: JSON.stringify({ email: 'release-check@example.com', password: 'not-a-password' }),
			signal: AbortSignal.timeout(PAGE_TIMEOUT_MS)
		});
		expect(res.status === 401, `it answered ${res.status}`);
	});

	const models = new Map([
		[`${config.llmProvider}/${config.llmModel}`, [config.llmProvider, config.llmModel]],
		[
			`${config.llmWritingProvider}/${config.llmWritingModel}`,
			[config.llmWritingProvider, config.llmWritingModel]
		]
	]);
	await Promise.all(
		[...models].map(([name, [provider, model]]) =>
			check(`AI model ${name}`, () => askModel(provider, model))
		)
	);

	if (!FULL) {
		// The full run prints a CV, which is the same machinery and more.
		await check('page to PDF', async () => {
			const context = await launchBrowser({ headless: true, owner: 'check-release' });
			try {
				const page = await context.newPage();
				await page.goto(`${APP}/terms`, { waitUntil: 'load', timeout: 30_000 });
				return expectPdf(await page.pdf({ format: 'A4' }));
			} finally {
				await context.close();
			}
		});
		say('  skip  signed-in pages and CV: only with --full, which writes a demo account');
		return;
	}

	const templateId = await templateUserId();
	if (!templateId) {
		failures++;
		say(
			'  FAIL  signed-in pages: no demo template account here (dist-scripts/demo-seed-template.mjs)'
		);
		return;
	}
	await checkSignedIn(templateId);
}

main()
	.catch((error) => {
		failures++;
		say(`  FAIL  the check itself stopped: ${error instanceof Error ? error.message : error}`);
	})
	.finally(() => process.exit(failures > 0 ? 1 : 0));
