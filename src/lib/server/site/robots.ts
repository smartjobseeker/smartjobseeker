/**
 * The text of `/robots.txt` and `/sitemap.xml`, as functions of what the
 * deployment says about itself, so both can be tested without a request.
 */

/**
 * Crawlers are asked to stay out of the API and out of demo links, which mint
 * an account per visit. Everything else is either a public page or redirects
 * to the login, and a page that should stay out of the index says so itself
 * with `noindex`: a crawler has to be allowed to fetch a page to read that.
 * That is why an environment with indexing off does not answer `Disallow: /`.
 */
export function robotsTxt(opts: { indexing: boolean; origin: string }): string {
	const lines = ['User-agent: *', 'Disallow: /api/', 'Disallow: /demo/'];
	if (opts.indexing && opts.origin) {
		lines.push('', `Sitemap: ${opts.origin}/sitemap.xml`);
	}
	return lines.join('\n') + '\n';
}

function escapeXml(value: string): string {
	return value
		.replace(/&/g, '&amp;')
		.replace(/</g, '&lt;')
		.replace(/>/g, '&gt;')
		.replace(/"/g, '&quot;');
}

/** No `lastmod`: nothing here records when a page last changed, and a made-up date is worse than none. */
export function sitemapXml(origin: string, paths: string[]): string {
	const urls = paths
		.map((path) => `\t<url><loc>${escapeXml(`${origin}${path}`)}</loc></url>`)
		.join('\n');
	return `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${urls}\n</urlset>\n`;
}
