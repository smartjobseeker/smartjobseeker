/**
 * An href for a URL the app did not write.
 *
 * A profile's links are typed by its owner (a website, a project URL, a
 * certificate link) or brought in by an import, and profile pages are public.
 * `javascript:` and `data:` in an href run on click, on the app's origin, for
 * whoever reads the page. So a link is rendered only when its scheme is one of
 * the four below, and that is decided here, where the href is written, since
 * the rows already stored were checked by nothing.
 *
 * `undefined` for anything else, which renders an anchor with no href: plain
 * text, which is what a URL nobody should follow is.
 */

const SAFE_SCHEMES = ['http:', 'https:', 'mailto:', 'tel:'];

export function externalHref(href: unknown): string | undefined {
	if (typeof href !== 'string' || !href.trim()) return undefined;
	try {
		// The URL parser drops the tabs and newlines a browser would, so
		// "java\tscript:" is read here as the browser reads it.
		return SAFE_SCHEMES.includes(new URL(href.trim(), 'https://invalid.example/').protocol)
			? href.trim()
			: undefined;
	} catch {
		return undefined;
	}
}
