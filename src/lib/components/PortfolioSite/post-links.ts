/**
 * A post's address on the portfolio's blog, from the blog's own address as
 * the load built it, keeping the visitor's query (a share link's token). Pure.
 */
export function postHref(blogHref: string, slug: string): string {
	const [path, query] = blogHref.split('?');
	return `${path}/${encodeURIComponent(slug)}${query ? `?${query}` : ''}`;
}
