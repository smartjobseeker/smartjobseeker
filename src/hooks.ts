/**
 * Universal hooks: these run on the server and in the browser.
 */
import type { Reroute } from '@sveltejs/kit/hooks';
import {
	SITE_ROOT_META,
	parseSiteRootMeta,
	rerouteTo,
	type SiteRoot
} from '#lib/portfolio-site-root.ts';

/**
 * The site root a page said it had, kept for the rest of the visit once found:
 * a client-side visit to a page without the tag (the privacy page) must not
 * make Back to `/` forget it. Looked for again on each call until found.
 */
let siteRoot: SiteRoot | null | undefined;

/**
 * `/` on an owner's own domain is their portfolio (see portfolio-site-root.ts).
 * Only the browser asks here: on the server the proxy has already rewritten the
 * path, and the server cannot tell which domain a request came through.
 */
export const reroute: Reroute = ({ url }) => {
	if (typeof document === 'undefined') return undefined;
	if (siteRoot === undefined || siteRoot === null) {
		const meta = document.querySelector(`meta[name="${SITE_ROOT_META}"]`);
		siteRoot = parseSiteRootMeta(meta?.getAttribute('content'));
	}
	return rerouteTo(url, siteRoot);
};
