/**
 * Server-side loading of per-profile portfolio themes: the `portfolio` kind of
 * `presentation_templates`.
 *
 * The mirror of `resume-templates.ts`. Both pin their own `kind` and neither
 * takes it as a parameter, which is what keeps a theme out of the CV template
 * switcher and a CV template off the public site.
 */

import type { PortfolioTheme, PortfolioThemeConfig } from '#lib/portfolio-themes.ts';
import { bareHost } from '#lib/portfolio-site-root.ts';
import { getBaseUrl } from '#lib/server/utils/export-url-builder.ts';
import {
	loadTemplateOfKind,
	loadTemplateOfKindById,
	loadTemplatesOfKind,
	isTemplateOwnedOfKind
} from './presentation-templates';

const KIND = 'portfolio' as const;

/** Whether one host is the other, or a subdomain of it either way. */
function sameSite(a: string, b: string): boolean {
	return a === b || a.endsWith(`.${b}`) || b.endsWith(`.${a}`);
}

/**
 * The theme without a `siteUrl` on the app's own domain.
 *
 * `siteUrl` names the owner's own domain: the canonical link points there, and
 * the pages tell the browser that `/` on that host is this portfolio
 * (#lib/portfolio-site-root.ts). Naming the app's domain instead would make `/`
 * there this portfolio for anyone who had opened it, in place of the app's front
 * page. The app is served under more than its configured address (a preview box
 * answers for the apex as well), so a host that contains the app's, or that the
 * app's contains, is refused too.
 */
export function withoutAppSiteUrl(
	theme: PortfolioTheme,
	appUrl: string = getBaseUrl()
): PortfolioTheme {
	const siteUrl = theme.config?.siteUrl;
	if (typeof siteUrl !== 'string') return theme;
	let site: string;
	let app: string;
	try {
		site = bareHost(new URL(siteUrl.trim()).hostname);
		app = bareHost(new URL(appUrl).hostname);
	} catch {
		return theme;
	}
	if (!sameSite(site, app)) return theme;
	const { siteUrl: _siteUrl, ...config } = theme.config;
	return { ...theme, config };
}

/** All published portfolio themes for a profile, in sort order. */
export async function getPortfolioThemesForProfile(profileId: number): Promise<PortfolioTheme[]> {
	return (await loadTemplatesOfKind<PortfolioThemeConfig>(profileId, KIND)).map((t) =>
		withoutAppSiteUrl(t)
	);
}

/** A single published portfolio theme by slug, or null. */
export async function getPortfolioTheme(
	profileId: number,
	slug: string
): Promise<PortfolioTheme | null> {
	const theme = await loadTemplateOfKind<PortfolioThemeConfig>(profileId, KIND, slug);
	return theme && withoutAppSiteUrl(theme);
}

/** A single published portfolio theme by id, or null — what the publish pointer resolves through. */
export async function getPortfolioThemeById(
	profileId: number,
	themeId: number
): Promise<PortfolioTheme | null> {
	const theme = await loadTemplateOfKindById<PortfolioThemeConfig>(profileId, KIND, themeId);
	return theme && withoutAppSiteUrl(theme);
}

/** Whether a portfolio theme id belongs to this profile. */
export async function isPortfolioThemeOwned(profileId: number, themeId: number): Promise<boolean> {
	return isTemplateOwnedOfKind(profileId, KIND, themeId);
}
