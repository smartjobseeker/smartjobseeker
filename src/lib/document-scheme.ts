/**
 * Which scheme a document page (the resume, the CV, the complete profile, a
 * share link) shows its sheet in: routes/p/[slug]/(document)/+layout.svelte.
 *
 * The reader's own pick on the page's switch wins. It is the portfolio's
 * stored choice (PortfolioSite/showcase/scheme.ts), one key for both: a
 * reading preference, so a recruiter who picked light on the portfolio sees
 * the resume light too. Without a pick, or on "auto", the page follows the
 * app's theme, the class app.html puts on <html>: the system setting, or the
 * theme picked in the app.
 */

import type { SchemePreference } from '#lib/components/PortfolioSite/showcase/scheme.ts';

export type Scheme = 'light' | 'dark';

/** The app's theme from <html>'s class list; light when it names none. */
export function pageTheme(className: string): Scheme {
	return /(^|\s)theme-dark(\s|$)/.test(className) ? 'dark' : 'light';
}

/** The scheme to draw: the reader's pick, else the app's theme. */
export function documentScheme(chosen: SchemePreference | null, theme: Scheme): Scheme {
	return chosen === 'light' || chosen === 'dark' ? chosen : theme;
}
