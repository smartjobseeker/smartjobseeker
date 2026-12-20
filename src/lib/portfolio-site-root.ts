/**
 * A portfolio served at the root of its owner's own domain.
 *
 * A theme can name the site it is served under (`siteUrl`), and the proxy in
 * front of that domain rewrites `/` to `/p/<slug>/portfolio`. That covers a
 * page load, which reaches the server. It does not cover the browser's own
 * router: after a click into a work page, Back asks the router for `/`, which
 * it matches against the app's routes and finds the app's front page, not the
 * portfolio. The universal `reroute` hook (src/hooks.ts) asks here instead.
 *
 * The page says where its root is in a meta tag (SiteRootMeta.svelte), on the
 * pages of a theme with a `siteUrl` only, and naming that URL's host, so `/` is
 * rerouted on the owner's domain and nowhere else: the app's own address keeps
 * its front page.
 */

/** The meta tag's name. */
export const SITE_ROOT_META = 'sjs-site-root';

export interface SiteRoot {
	/** The host the site is served under, without a leading `www.`. */
	host: string;
	/** The route `/` stands for there: `/p/<slug>/portfolio`. */
	root: string;
}

/** A host without its `www.`, so the apex and www name the same site. */
export function bareHost(host: string): string {
	return host.toLowerCase().replace(/^www\./, '');
}

/** The site root a theme's `siteUrl` gives a profile's portfolio, or null without one. */
export function siteRootFor(siteUrl: unknown, slug: string): SiteRoot | null {
	if (typeof siteUrl !== 'string' || !slug) return null;
	let url: URL;
	try {
		url = new URL(siteUrl.trim());
	} catch {
		return null;
	}
	if (url.protocol !== 'https:' && url.protocol !== 'http:') return null;
	// Only a site at its domain's root: under a path, `/` is someone else's.
	if (url.pathname !== '/' && url.pathname !== '') return null;
	return { host: bareHost(url.hostname), root: `/p/${encodeURIComponent(slug)}/portfolio` };
}

/** The route to resolve `url` to on a site whose root is `site`, or undefined to leave it. */
export function rerouteTo(url: URL, site: SiteRoot | null): string | undefined {
	if (!site || url.pathname !== '/') return undefined;
	return bareHost(url.hostname) === site.host ? site.root : undefined;
}

/** Reads the meta tag, `<root> <host>`. */
export function parseSiteRootMeta(content: string | null | undefined): SiteRoot | null {
	const [root, host] = (content ?? '').trim().split(/\s+/);
	if (!root?.startsWith('/p/') || !host) return null;
	return { host: bareHost(host), root };
}
