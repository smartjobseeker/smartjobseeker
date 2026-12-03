/**
 * The public site's pages: what the header and footer link to, and what the
 * sitemap lists. One list, so a page added to the navigation is in the sitemap
 * and the other way round.
 *
 * Paths are written without the leading slash because that is what `resolve()`
 * takes for a static route.
 */

import { guideSections } from '#lib/guide/index.ts';

export type SitePath = 'guide' | 'pricing' | 'download' | 'privacy' | 'terms';

export interface SiteLink {
	path: SitePath;
	label: string;
}

/** The header, in reading order: what it is, what it costs, how to get it. */
export const SITE_NAV: SiteLink[] = [
	{ path: 'guide', label: 'Guide' },
	{ path: 'pricing', label: 'Pricing' },
	{ path: 'download', label: 'Download' }
];

export const SITE_LEGAL: SiteLink[] = [
	{ path: 'privacy', label: 'Privacy' },
	{ path: 'terms', label: 'Terms' }
];

/** Where the code is. The app, the desktop app and the container are all public. */
export const SOURCE_REPOS = {
	app: 'https://github.com/smartjobseeker/smartjobseeker',
	desktop: 'https://github.com/smartjobseeker/desktop',
	browser: 'https://github.com/smartjobseeker/browser'
} as const;

/**
 * Every indexable path, with a leading slash, front page first. `/guide`
 * itself is left out: it only redirects to its first section.
 */
export function sitemapPaths(): string[] {
	return [
		'/',
		'/pricing',
		'/download',
		...guideSections.map((s) => `/guide/${s.slug}`),
		'/privacy',
		'/terms'
	];
}
