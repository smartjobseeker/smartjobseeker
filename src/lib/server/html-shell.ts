import { BASE_LOCALE, isKnownLocale } from '#lib/resume-translations.ts';

/**
 * Fill in what app.html cannot know until a page has rendered: the theme, and
 * the language of a public document (`/p/[slug]/resume?lang=nl`), which its
 * load reports through `locals.documentLocale`.
 *
 * Both are plain replacements on the root tag, so they depend on app.html
 * spelling out `<html lang="en"` and `class="theme-light"`. The test holds
 * app.html to that, because a replacement that finds nothing fails silently:
 * every Dutch CV would be English again with nothing red anywhere.
 *
 * It also takes the app's own icon out of a page that brings one, which a
 * portfolio site does when its theme has a favicon. Two icon links are a
 * choice left to the browser, and the ones that prefer SVG or the first link
 * showed the app's magnifying glass on somebody's own domain. The app's link
 * is found by its `data-app-icon` mark, held by the same test.
 */
export function shapeHtmlShell(html: string, theme: string, locale: string | undefined): string {
	const lang = isKnownLocale(locale) ? locale : BASE_LOCALE;
	const shaped = html
		.replace('class="theme-light"', `class="theme-${theme}"`)
		.replace('<html lang="en"', `<html lang="${lang}"`);
	const icons = shaped.match(ICON_LINK)?.length ?? 0;
	return icons > 1 ? shaped.replace(APP_ICON_LINK, '') : shaped;
}

/** Any `<link rel="icon">`, the app's and a page's alike. */
const ICON_LINK = /<link\s[^>]*\brel="icon"/g;
/** The one app.html prints, with the whitespace that follows it. */
const APP_ICON_LINK = /<link\s[^>]*\bdata-app-icon[^>]*>\s*/;
