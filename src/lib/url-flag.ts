/**
 * A one-time flag in the address, such as `?started` on an application that
 * Start Application just made: the page reads it once and takes it out, so
 * Back, a reload or a copied link doesn't show its notice again.
 *
 * Takes any address with an `href`, `page.url`'s read-only one included.
 * Returns a copy without the flag, or null when the flag isn't there.
 */
export function withoutFlag(url: { readonly href: string }, name: string): URL | null {
	const rest = new URL(url.href);
	if (!rest.searchParams.has(name)) return null;
	rest.searchParams.delete(name);
	return rest;
}
