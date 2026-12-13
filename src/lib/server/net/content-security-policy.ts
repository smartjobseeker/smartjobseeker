/**
 * The Content Security Policy the app sends with every page.
 *
 * It comes in two parts because they are known at different times.
 *
 * `baseDirectives` is what the code itself needs and is given to SvelteKit in
 * `vite.config.ts`. Scripts carry no `'unsafe-inline'`, so SvelteKit signs
 * its own inline start-up script with a nonce per response, and markup that
 * found its way into a page cannot run script. The one inline script in
 * `app.html` carries the same nonce.
 *
 * `runtimeSources` is what an environment adds: the analytics server and the
 * error tracker, both set per instance, and on a dev server its hot-reload
 * socket. The request hook appends them to the header SvelteKit wrote, so one
 * build serves any instance.
 *
 * This file is imported by `vite.config.ts`: keep it free of `#lib` and
 * `$app` imports.
 */

import type { sveltekit } from '@sveltejs/kit/vite';

/** SvelteKit's own options, read off its plugin: the package exports no name for them. */
export type KitOptions = NonNullable<Parameters<typeof sveltekit>[0]>;

/** The directives SvelteKit accepts, so a misspelt keyword fails the type check. */
type Directives = NonNullable<NonNullable<KitOptions['csp']>['directives']>;

/**
 * `this.__e=event`, the attribute Svelte writes on a server-rendered element
 * that listens for `load` or `error`, so an event that fires before the page
 * is interactive is not lost. It is an inline handler, which a policy without
 * `'unsafe-inline'` refuses unless its hash is named. The test works the hash
 * out again from the text.
 */
export const SVELTE_EVENT_CAPTURE = 'this.__e=event';
export const SVELTE_EVENT_CAPTURE_HASH =
	'sha256-7dQwUgLau1NFCCGjfn9FsYptB6ZtWxJin6VohGIu20I=' as const;

/** The captcha on sign-up and on a public contact form. Its script, frame and checks. */
const CAPTCHA = 'https://challenges.cloudflare.com';

/**
 * Keywords are written bare (`self`, `none`); SvelteKit adds the quotes.
 *
 * Styles keep `'unsafe-inline'`: the editors and the document previews set
 * inline styles, and a style cannot run code.
 */
export const baseDirectives = {
	'default-src': ['self'],
	'script-src': ['self', CAPTCHA],
	'script-src-attr': ['unsafe-hashes', SVELTE_EVENT_CAPTURE_HASH],
	'connect-src': ['self', CAPTCHA],
	// Our own origin only: platform logos are fetched by our server
	// (`platform-logo.ts`), so no visitor's browser calls a third party for an
	// image. Uploads preview as blob: and data:.
	'img-src': ['self', 'data:', 'blob:'],
	'style-src': ['self', 'unsafe-inline', CAPTCHA],
	'frame-src': ['self', CAPTCHA],
	'font-src': ['self'],
	'object-src': ['none'],
	'base-uri': ['self'],
	'form-action': ['self'],
	'frame-ancestors': ['self']
} satisfies Directives;

export interface RuntimeSources {
	script: string[];
	connect: string[];
}

/** The origin of a URL, or null for anything that is not an http(s) address. */
function webOrigin(value: string | undefined): string | null {
	if (!value) return null;
	try {
		const url = new URL(value);
		return url.protocol === 'https:' || url.protocol === 'http:' ? url.origin : null;
	} catch {
		return null;
	}
}

/**
 * What this instance's settings add to the policy: the analytics server
 * (its script, and where the script reports to) and the error tracker the
 * browser reports to.
 *
 * A dev server adds its hot-reload socket. That socket is on the public
 * hostname, which is another origin for a browser that opened the app by its
 * container address, as the browser tests do.
 */
export function runtimeSources(env: {
	analyticsUrl?: string;
	errorTrackerDsn?: string;
	hotReloadHost?: string;
}): RuntimeSources {
	const analytics = webOrigin(env.analyticsUrl);
	const errors = webOrigin(env.errorTrackerDsn);
	const hotReload =
		env.hotReloadHost && /^[a-z0-9.-]+(:\d+)?$/i.test(env.hotReloadHost)
			? `wss://${env.hotReloadHost}`
			: null;
	return {
		script: analytics ? [analytics] : [],
		connect: [analytics, errors, hotReload].filter((source): source is string => source !== null)
	};
}

/**
 * Append sources to the `script-src` and `connect-src` of a policy header.
 * A directive the header lacks is left out rather than added: a policy
 * without `connect-src` falls back to `default-src`, and adding one here
 * would narrow it to the appended sources alone.
 */
export function withRuntimeSources(header: string, sources: RuntimeSources): string {
	const additions: Record<string, string[]> = {
		'script-src': sources.script,
		'connect-src': sources.connect
	};
	return header
		.split(';')
		.map((part) => part.trim())
		.filter((part) => part !== '')
		.map((part) => {
			const [name, ...present] = part.split(/\s+/);
			const extra = (additions[name.toLowerCase()] ?? []).filter(
				(source) => !present.includes(source)
			);
			return extra.length === 0 ? part : [name, ...present, ...extra].join(' ');
		})
		.join('; ');
}
