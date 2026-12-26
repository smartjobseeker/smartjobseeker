/**
 * Who may see a profile's portfolio site, and with which version and theme.
 *
 * The public portfolio page and the blog pages beside it ask the same
 * questions before they render anything: may this visitor see the site at all
 * (published, a share token, the key a portfolio link left, or the owner),
 * which version feeds it, and which theme dresses it. They used to be written
 * out in the portfolio page alone; the blog made a second reader, and an
 * access rule kept in two places is one that drifts.
 *
 * The private CV page (portfolio/cv) asks differently, opening for the owner
 * and a key holder only, and keeps its own.
 */

import { error } from '@sveltejs/kit';
import type { Cookies } from '@sveltejs/kit';
import { getProfileForPublicPage } from '#lib/server/profile/default.ts';
import {
	checkProfileAccess,
	getVersionIdBySlug,
	type AccessControlResult
} from '#lib/server/profile/access-control.ts';
import { incrementTokenVisit, touchTokenVisit } from '#lib/server/auth/token-validation.ts';
import {
	getPortfolioTheme,
	getPortfolioThemeById,
	getPortfolioThemesForProfile
} from '#lib/server/profile/portfolio-themes.ts';
import { givePortfolioKey, readPortfolioKey } from '#lib/server/profile/portfolio-key.ts';
import { hasPrivateCv, type PortfolioTheme } from '#lib/portfolio-themes.ts';
import { anonymousTheme, isAnonymousChain } from '#lib/server/profile/anonymity.ts';
import { pageProfile } from '#lib/server/profile/page-profile.ts';
import { homePageProfile } from '#lib/server/profile/portfolio-pages.ts';
import { subjectLabels, type SubjectLabels } from '#lib/server/posts/subject-labels.ts';

export interface PortfolioSiteRequest {
	slug: string;
	url: URL;
	locals: App.Locals;
	cookies: Cookies;
}

export interface PortfolioSite {
	// The full profile row and tree, as getProfileForPublicPage returns it.
	profile: NonNullable<Awaited<ReturnType<typeof getProfileForPublicPage>>>;
	owner: boolean;
	access: AccessControlResult;
	/** May open the private CV page: the owner, or a portfolio link's key. */
	holdsKey: boolean;
	/** The share token in the URL, when there was one. */
	token: string | null;
	versionId: number;
	/** Without what names the owner when the version is anonymous (`anonymousTheme`). */
	theme: PortfolioTheme;
}

/**
 * Resolve the site for a request, or throw the error the page should show.
 *
 * Counts a share link's visit and leaves a portfolio link's key, as the
 * portfolio page always did, so whichever page a link names behaves the same.
 */
export async function resolvePortfolioSite(req: PortfolioSiteRequest): Promise<PortfolioSite> {
	const { slug, url, locals, cookies } = req;
	const token = url.searchParams.get('t');

	const profile = await getProfileForPublicPage(slug);
	if (!profile) {
		throw error(404, `Profile not found: ${slug}`);
	}

	let access: AccessControlResult = await checkProfileAccess({
		profile,
		token,
		userId: locals.user?.id,
		routeType: 'portfolio'
	});
	const owner = access.accessType === 'owner';

	// The key a portfolio link left in this browser, if it still opens the site.
	const key = owner ? null : await readPortfolioKey(cookies, url, profile.id);

	if (!access.allowed) {
		// A token in the URL that does not check out stays an error. Without one,
		// a site that is not published yet is open to whoever holds its key, as
		// it is to whoever holds the link.
		if (token || !key) {
			throw error(access.statusCode, access.message);
		}
		access = {
			allowed: true,
			statusCode: 200,
			message: 'Key access granted',
			versionId: key.versionId,
			tokenId: key.tokenId,
			accessType: 'token'
		};
		await touchTokenVisit(key.tokenId);
	} else if (access.accessType === 'token' && access.tokenId) {
		await incrementTokenVisit(access.tokenId);
		// A portfolio link in the URL leaves its key too, so the way to the
		// private CV page works for this visitor as it does after s/[token].
		if (token && access.tokenFormat === 'portfolio') {
			givePortfolioKey(cookies, url, profile.id, token, access.tokenExpiresAt);
		}
	}
	const holdsKey = owner || !!key || access.tokenFormat === 'portfolio';

	// Which version feeds the site. An owner may preview any of them with
	// `?version=`; everyone else gets the published one, which access control
	// has already read off the profile.
	let versionId = access.versionId;
	if (!versionId && owner) {
		const versionSlug = url.searchParams.get('version');
		versionId = versionSlug
			? ((await getVersionIdBySlug(profile.id, versionSlug)) ?? undefined)
			: (profile.public_portfolio_version_id ?? undefined);
	}

	// Which theme dresses it. `?theme=` is an owner-only preview by slug, for
	// trying a theme before publishing it; everyone else sees the published
	// one. Either way the loader pins kind=portfolio, so a CV template slug
	// resolves to nothing rather than rendering as a site.
	const themeSlug = url.searchParams.get('theme');
	let theme =
		themeSlug && owner
			? await getPortfolioTheme(profile.id, themeSlug)
			: profile.public_portfolio_theme_id
				? await getPortfolioThemeById(profile.id, profile.public_portfolio_theme_id)
				: null;
	// A link may show the site before it is published, as s/[token] always
	// could: with the profile's first theme then. See that route for why.
	if (!theme && access.accessType === 'token') {
		theme = (await getPortfolioThemesForProfile(profile.id))[0] ?? null;
	}

	// Published means BOTH pointers, so a site missing either is not published
	// — not a blank page, and not an undressed one. The half state is reachable
	// (a theme deleted out from under a published site nulls its own pointer by
	// foreign key), which is exactly why this is checked here rather than
	// trusted from the access-control column alone.
	if (!theme || !versionId) {
		throw error(
			404,
			owner
				? 'This portfolio is not published yet. Publish a theme from Profile → Portfolio Site.'
				: 'Not found'
		);
	}

	if (isAnonymousChain(profile.profile_versions, versionId)) theme = anonymousTheme(theme);

	return { profile, owner, access, holdsKey, token, versionId, theme };
}

/**
 * The names the blog may give a post's subject: only what the site's public
 * page shows, as it shows it (anonymised, hidden rows gone, the career left
 * out where the theme keeps it on a private CV page). See
 * server/posts/subject-labels.ts.
 */
export function siteSubjectLabels(site: PortfolioSite): SubjectLabels {
	const shown = pageProfile(site.profile, site.versionId);
	const tree = hasPrivateCv(site.theme.config) ? homePageProfile(shown, site.versionId) : shown;
	return subjectLabels(tree, site.versionId);
}
