import type { Handle, HandleServerError } from '@sveltejs/kit/hooks';
import { json, redirect } from '@sveltejs/kit';
import { svelteKitHandler } from 'better-auth/svelte-kit';
import { building } from '$app/env';
import { auth } from '#lib/server/auth/better-auth.ts';
import type { User } from '#lib/server/auth/better-auth.ts';
import { config } from '#lib/server/config.ts';
import { internalRenderUserId } from '#lib/server/auth/internal-render.ts';
import { dbDirect as db } from '#lib/server/db/index.ts';
import { eq } from 'drizzle-orm';
import { users } from '#lib/server/db/schema.ts';
import { Sentry } from '#lib/server/monitoring/sentry.ts';
import { initTelemetry } from '#lib/server/monitoring/telemetry.ts';
import { aiRateLimiter, createRateLimitResponse } from '#lib/server/middleware/rate-limit.ts';
import {
	bodyKb,
	takesUploads,
	WRITE_BUDGET_MESSAGE,
	withinWriteBudget,
	writeBudgetActionResult
} from '#lib/server/middleware/write-budget.ts';
import { shapeHtmlShell } from '#lib/server/html-shell.ts';
import { runtimeSources, withRuntimeSources } from '#lib/server/net/content-security-policy.ts';
import { isCrossSiteForm } from '#lib/server/net/cross-site-form.ts';
import { isPublicApiRoute } from '#lib/server/auth/public-api-routes.ts';
import {
	callsModel,
	gatedPath,
	isAdminArea,
	isAdminPath,
	isApiPath,
	isAppRoute,
	isRead
} from '#lib/server/auth/gated-path.ts';
import { accountBlock, type AccountState } from '#lib/server/auth/guards.ts';
import { recordSeen } from '#lib/server/account/last-seen.ts';
import { ADMIN_VIEW_REFUSAL, refusedInAdminView } from '#lib/server/auth/admin-view.ts';
import { recordOrRefuse } from '#lib/server/admin-access/request.ts';
import {
	SECOND_FACTOR_SETTINGS_PATH,
	withoutUnprotectedRights
} from '#lib/server/auth/second-factor.ts';

initTelemetry('sveltekit');

function getSystemTheme(request: Request): 'light' | 'dark' {
	// Try to detect system preference from headers
	const acceptHeader = request.headers.get('sec-ch-prefers-color-scheme');
	if (acceptHeader === 'dark') {
		return 'dark';
	}

	// Check Accept header for dark mode preference
	const accept = request.headers.get('accept');
	if (accept && accept.includes('dark')) {
		return 'dark';
	}

	// Check for time-based heuristics (rough estimate)
	// This is a fallback when no other indicators are available
	const now = new Date();
	const hour = now.getHours();

	// If it's between 6 PM and 6 AM, lean towards dark theme
	if (hour >= 18 || hour <= 6) {
		return 'dark';
	}

	return 'light';
}

function getThemeFromRequest(request: Request): string {
	// First check for theme preference cookie
	const cookies = request.headers.get('cookie');
	let themePref = 'auto'; // Default to auto for new users

	if (cookies) {
		const themeCookie = cookies.split(';').find((cookie) => cookie.trim().startsWith('theme='));

		if (themeCookie) {
			const theme = themeCookie.split('=')[1]?.trim();
			if (theme === 'dark' || theme === 'light' || theme === 'auto') {
				themePref = theme;
			}
		}
	}

	// If auto, determine actual theme based on system preference
	if (themePref === 'auto') {
		return getSystemTheme(request);
	}

	return themePref;
}

/**
 * What this instance adds to the page policy SvelteKit writes: its analytics
 * server and its error tracker. See $lib/server/net/content-security-policy.
 */
const policySources = runtimeSources({
	analyticsUrl: process.env.SJS_UMAMI_URL,
	errorTrackerDsn: process.env.PUBLIC_SENTRY_DSN,
	hotReloadHost: import.meta.env.DEV ? process.env.SJS_HOSTNAME : undefined
});

export const handle: Handle = async (input) => {
	// SvelteKit's own check, made here so the OAuth token endpoint can be left
	// out of it. Not on a dev server, as SvelteKit's was not: its origin is not
	// the address the browser has.
	const { request, url, route } = input.event;
	if (!import.meta.env.DEV && isCrossSiteForm(request, url.origin, route.id)) {
		return json(
			{ message: `Cross-site ${request.method} form submissions are forbidden` },
			{ status: 403 }
		);
	}

	const response = await handleRequest(input);
	// Only pages carry the header; an API answer or a redirect has none.
	const policy = response.headers.get('content-security-policy');
	if (policy) {
		response.headers.set('content-security-policy', withRuntimeSources(policy, policySources));
	}
	return response;
};

const handleRequest: Handle = async ({ event, resolve }) => {
	// Internal rendering bypass (for server-side PDF generation). Fail-closed,
	// and deliberately a function of the headers alone — see
	// $lib/server/auth/internal-render for what it refuses and why.
	const internalUserId = internalRenderUserId(event.request.headers, config.internalRenderSecret);

	// What the gates below decide on: the route that matched, not the URL as it
	// was sent. See $lib/server/auth/gated-path for the request that showed why.
	const gated = gatedPath(event.route.id, event.url.pathname);

	if (internalUserId) {
		// The renderer prints documents. It has no business under /admin, and this
		// return comes before the admin gate, so say no here.
		if (isAdminPath(gated)) {
			return json({ error: 'Admin access required' }, { status: 403 });
		}
		event.locals.user = { id: internalUserId } as User;
		event.locals.session = null;
		return await resolve(event);
	}

	// Backward compat: redirect old /dashboard/* URLs to new paths
	if (event.url.pathname.startsWith('/dashboard')) {
		const newPath = event.url.pathname.replace(/^\/dashboard/, '') || '/home';
		redirect(301, newPath + event.url.search);
	}

	// Get session and populate locals FIRST, before svelteKitHandler
	// This ensures event.locals is populated when resolve() is called
	try {
		const session = await auth.api.getSession({
			headers: event.request.headers
		});
		event.locals.user = session?.user ?? null;
		event.locals.session = session?.session ?? null;
	} catch {
		// Invalid/expired session - clear locals and let the page handle auth
		event.locals.user = null;
		event.locals.session = null;
	}

	// An admin or staff flag counts only on an account with two-step sign-in
	// ($lib/server/auth/second-factor). Done here, before anything reads the
	// flags, so every check further on (the gates below, each action's own,
	// opening an account as its user) answers for the same user.
	event.locals.rightsWithheld = false;
	if (event.locals.user) {
		const held = withoutUnprotectedRights(event.locals.user);
		event.locals.user = held.user;
		event.locals.rightsWithheld = held.withheld;
	}

	// Admin impersonation
	event.locals.adminUser = null;
	const impersonateId = event.cookies.get('sjs_impersonate');
	if (impersonateId && event.locals.user) {
		if ((event.locals.user as { is_admin?: boolean }).is_admin) {
			const targetUser = await db.query.users.findFirst({
				where: eq(users.id, impersonateId)
			});
			if (targetUser) {
				event.locals.adminUser = event.locals.user;
				event.locals.user = targetUser as User;
			} else {
				event.cookies.delete('sjs_impersonate', { path: '/' });
			}
		} else {
			event.cookies.delete('sjs_impersonate', { path: '/' });
		}
	}

	// Record that the account is in use, for the idle rule that stops matching
	// and scheduled searches for accounts nobody uses ($lib/server/account/
	// last-seen). Not while an admin impersonates it: that is the admin looking.
	if (event.locals.user && !event.locals.adminUser) {
		recordSeen(event.locals.user.id);
	}

	const pathname = event.url.pathname;

	// Handle Better Auth routes (e.g., /api/auth/*), and ONLY those.
	//
	// `svelteKitHandler` returns `resolve(event)` for any path it does not
	// recognise as an auth path, so the previous
	//
	//     const authResponse = await svelteKitHandler(…);
	//     if (authResponse) return authResponse;
	//
	// matched every request that reached it and ended the hook right there. Every
	// line below was dead: the /api/* auth gate, the approval and deletion
	// checks, the AI rate limiter, and the theme transform. Verified rather than
	// reasoned — a probe log after that block got zero hits on `/login` and
	// `/api/contacts`, and a `theme=dark` cookie still rendered
	// `class="theme-light"`.
	//
	// In dev, Vite's origin is http://localhost:PORT, which does not match the
	// public baseURL behind a reverse proxy, so better-auth's origin check has to
	// be bypassed by calling the handler directly.
	// better-auth's default basePath: the config never sets one, so the
	// `auth.options.basePath` this used to read was always undefined.
	if (pathname === '/api/auth' || pathname.startsWith('/api/auth/')) {
		if (import.meta.env.DEV) {
			return auth.handler(event.request);
		}
		try {
			return await svelteKitHandler({ event, resolve, auth, building });
		} catch {
			// Session error (e.g., stale token) - clear session cookie and continue
			event.locals.user = null;
			event.locals.session = null;
		}
	}

	// Enforce authentication on all /api/* routes by default.
	// New API routes are secure automatically: only the routes in
	// $lib/server/auth/public-api-routes skip this, and they check their callers
	// themselves.
	if (isApiPath(gated) && !isPublicApiRoute(gated)) {
		if (!event.locals.user) {
			return json({ error: 'Not authenticated' }, { status: 401 });
		}
		const block = accountBlock(event.locals.user as AccountState, !!event.locals.adminUser);
		if (block) return json({ error: block.message }, { status: 403 });

		// Throttle what calls a model, for the same reason the auth gate above is
		// central: a new /api/ai route should be covered by default rather than by
		// remembering. Reads are exempt — opening the assistant fetches a
		// transcript, and that must not spend from the bucket its next turn needs.
		if (callsModel(gated, event.request.method)) {
			if (!(await aiRateLimiter.consumeKey(event.locals.user.id))) {
				return createRateLimitResponse(aiRateLimiter.retryAfterSeconds());
			}
		}
	}

	// The same account check for everything under the app's pages.
	// `requireAuth` runs from the `(app)` layout's load, and SvelteKit runs a
	// form action before any load and an endpoint without one, so the layout
	// covered the page and neither its actions nor the downloads beside it
	// (SEC-037): a suspended account, one waiting for approval and one with
	// an erasure pending could each still post every form in the app, a new
	// connected-app key among them. None of the actions checks more than
	// "signed in", which stays theirs to refuse.
	if (isAppRoute(event.route.id)) {
		const block = accountBlock(event.locals.user as AccountState | null, !!event.locals.adminUser);
		if (block) {
			// What the layout answers a page with; an endpoint's answer is the same.
			if (isRead(event.request.method)) redirect(302, block.page);
			// A form submitted through `use:enhance` reads an action result, and
			// this one sends the person to the page that explains. Anything else
			// gets a refusal, for the reason the admin gate below gives.
			if (event.request.headers.get('x-sveltekit-action') === 'true') {
				return json({ type: 'redirect', status: 303, location: block.page });
			}
			return json({ error: block.message }, { status: 403 });
		}
	}

	// What an account sends us to keep, counted for every route at once (SEC-107).
	// A public route with a key of its own counts for itself.
	if (
		event.locals.user &&
		!isRead(event.request.method) &&
		!isPublicApiRoute(gated) &&
		!(await withinWriteBudget(
			event.locals.user.id,
			bodyKb(event.request, takesUploads(gated)),
			takesUploads(gated)
		))
	) {
		if (event.request.headers.get('x-sveltekit-action') === 'true') {
			return json(writeBudgetActionResult());
		}
		return json({ error: WRITE_BUDGET_MESSAGE, message: WRITE_BUDGET_MESSAGE }, { status: 429 });
	}

	// Some things an admin leaves to the person whose account they have open.
	if (event.locals.adminUser && refusedInAdminView(gated, event.request.method)) {
		if (event.request.headers.get('x-sveltekit-action') === 'true') {
			const refusal = { status: 403, message: ADMIN_VIEW_REFUSAL };
			return json({ type: 'error', status: 403, error: refusal });
		}
		return json({ error: ADMIN_VIEW_REFUSAL }, { status: 403 });
	}

	// Enforce admin on every /admin/* route, for the same reason the /api/ gate
	// above is central — plus one more that only bites here: `requireAdmin` lives
	// in `(app)/admin/+layout.server.ts`, and SvelteKit runs a form ACTION BEFORE
	// it runs any load. So the layout guard covers the page and none of the 21
	// actions underneath it.
	//
	// Measured on dev, not deduced: a non-admin session GETs
	// /admin/skill-ontology and is redirected 302 to /home, then POSTs
	// `?/rejectRelation` with the same cookie and gets 200 with the write
	// applied. `admin/users` escaped it only because every one of its actions
	// repeats the check inline; six other files do not.
	//
	// The endpoints behind those pages (`/api/admin/*`) are held to the same
	// rule here. Each of them checks for an admin itself, and a test holds them
	// to that, but this gate is the one place that decides what the record
	// below calls the admin area, so the two cannot drift apart.
	if (isAdminArea(gated)) {
		const asUser = event.locals.user as { is_admin?: boolean } | null;
		const asAdmin = event.locals.adminUser as { is_admin?: boolean } | null;
		if (!asUser?.is_admin && !asAdmin?.is_admin) {
			// A GET of a page keeps the redirect the layout would have given, so
			// nothing about browsing changes. Anything that writes gets a refusal
			// instead: a 302 on a POST is indistinguishable from success to a
			// caller that does not follow it, which is exactly how this went
			// unnoticed. An endpoint is refused whatever the method: the proxy
			// that asks `/api/admin/session` reads the status, not a redirect.
			const reads = event.request.method === 'GET' || event.request.method === 'HEAD';
			// An admin whose flag is held back for want of two-step sign-in is
			// sent to where it is turned on, and told so, in place of a redirect
			// home that explains nothing.
			const withheld = event.locals.rightsWithheld;
			if (reads && isAdminPath(gated)) {
				redirect(302, withheld ? SECOND_FACTOR_SETTINGS_PATH : '/home');
			}
			return json(
				{
					error: withheld
						? 'Admin access needs two-step sign-in. Turn it on under Settings.'
						: 'Admin access required'
				},
				{ status: 403 }
			);
		}
	}

	// Write down what is about to be done with admin rights, before it is done:
	// a request to the admin area, every request made while an account is open
	// as its user, and staff rights reaching past the viewer's own data on the
	// pages where they do. A request that cannot be written down is refused
	// ($lib/server/admin-access/log).
	const unrecorded = await recordOrRefuse(event, gated, (cause) => {
		if (process.env.SENTRY_DSN) Sentry.captureException(cause);
	});
	if (unrecorded) return unrecorded;

	// Apply theme, and the language of a public document (`/p/[slug]/resume?lang=nl`).
	// Its load sets `documentLocale`, and loads run inside resolve, so it is read
	// per chunk rather than here. Without it a Dutch CV told screen readers it was
	// English. Its PDF export prints this page but untagged, so it carries no
	// language either way.
	const theme = getThemeFromRequest(event.request);

	return await resolve(event, {
		transformPageChunk: ({ html }) => shapeHtmlShell(html, theme, event.locals.documentLocale)
	});
};

export const handleError: HandleServerError = ({ kind, error, event }) => {
	// SvelteKit 3 passes every error here, including a 404 or an `error(403, …)`
	// a load function threw on purpose. Kit 2 never did, so keep reporting only
	// what it used to: errors nobody threw on purpose, and anything at 500+.
	if (kind === 'validation') return;
	if (kind !== 'unknown' && error.status < 500) return;
	if (process.env.SENTRY_DSN) {
		Sentry.captureException(error, {
			extra: { url: event.url.pathname }
		});
	}
	console.error(error);
};
