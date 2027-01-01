/**
 * The public portfolio site.
 *
 * Enabled 2026-09-11, having thrown 404 since the dashboard redesign. It is
 * published the same way the resume and CV routes are: a column on `profiles`
 * naming the version to show, plus — unique to this route — one naming the
 * theme to show it with. Both null is the unpublished state, so there is no
 * enable flag that can disagree with whether there is anything to serve.
 *
 * Access goes through the same `checkProfileAccess` as the documents, which
 * means a `?t=` token works here too and a portfolio can be shown to one
 * person before the public URL is ever set. So does the key a portfolio share
 * link leaves in the visitor's browser (server/profile/portfolio-key.ts).
 *
 * A theme can keep the career on a private page of its own (`privateCv`, the
 * `cv` route beside this one). This page is then the public half: the
 * introduction and the featured projects, its data cut down to match
 * (server/profile/portfolio-pages.ts), with a way to the CV page for a
 * visitor who holds the key.
 */

import { resolvePortfolioSite } from '#lib/server/profile/portfolio-site.ts';
import { isKnownLocale } from '#lib/resume-translations.ts';
import { applyTranslations, loadTranslator } from '#lib/server/profile/translations.ts';
import { applyFieldVariants, loadFieldVariants } from '#lib/server/profile/field-variants.ts';
import { pageProfile } from '#lib/server/profile/page-profile.ts';
import { applySkillWords, loadDocumentSkillWords } from '#lib/server/profile/skill-words.ts';
import { gatesContact, withoutContact } from '#lib/server/profile/portfolio-contact.ts';
import { portfolioBusiness } from '#lib/server/profile/portfolio-business.ts';
import {
	homePageProfile,
	portfolioHrefs,
	portfolioQuery,
	sitePageProfile
} from '#lib/server/profile/portfolio-pages.ts';
import { hasPrivateCv, type PortfolioPage } from '#lib/portfolio-themes.ts';
import { portfolioSeoUrls } from '#lib/portfolio-seo.ts';
import { getBaseUrl } from '#lib/server/utils/export-url-builder.ts';
import { listPublishedPosts, pickTeasers, postsByProject } from '#lib/server/posts/public.ts';
import { subjectLabels } from '#lib/server/posts/subject-labels.ts';
import { publicPageRobots } from '#lib/server/profile/public-robots.ts';
import type { PageServerLoad } from './$types';

export const load: PageServerLoad = async ({ params, url, locals, cookies, setHeaders }) => {
	const { slug } = params;
	// Access, version and theme, as every page of the public site works them
	// out; see server/profile/portfolio-site.ts.
	const site = await resolvePortfolioSite({ slug, url, locals, cookies });
	const { profile, owner, holdsKey, token, versionId, theme } = site;
	const accessResult = site.access;

	// Reached through a share link or as a preview, the site is not for search
	// engines, as its work pages and blog are not (SEC-032).
	const published = !!profile.public_portfolio_theme_id && !!profile.public_portfolio_version_id;
	const robots = await publicPageRobots(
		profile.user_id,
		published && accessResult.accessType === 'public'
	);
	if (robots) setHeaders({ 'X-Robots-Tag': robots });

	// The same three overlays the documents apply, in the same order — see
	// server/profile/field-variants.ts.
	const langParam = url.searchParams.get('lang');
	const translator = await loadTranslator(profile.id, isKnownLocale(langParam) ? langParam : null);
	applyTranslations(profile, translator);
	locals.documentLocale = translator.locale;
	applyFieldVariants(profile, await loadFieldVariants(profile.id, versionId, translator));
	applySkillWords(
		profile,
		await loadDocumentSkillWords(profile, versionId),
		'portfolio',
		versionId
	);

	// The whole site on this one page, or its public half.
	const page: PortfolioPage = hasPrivateCv(theme.config) ? 'home' : 'site';

	// Only what the page renders: the tree is serialised into it, and the rest
	// of it is private. See server/profile/page-profile.ts. The public half of
	// a site with a private CV page carries none of the career, and a site on
	// one page carries the rows it shows and no others (see
	// server/profile/portfolio-pages.ts). A showcase keeps the contact details
	// out as well, behind its Turnstile gate; see
	// server/profile/portfolio-contact.ts.
	const shown = pageProfile(profile, versionId, translator.locale);
	const visible =
		page === 'home' ? homePageProfile(shown, versionId) : sitePageProfile(shown, versionId ?? null);
	const gated = gatesContact(theme) ? withoutContact(visible) : null;

	const hrefs =
		page === 'home' && holdsKey ? portfolioHrefs(profile.slug ?? slug, url, owner) : null;

	// The blog's latest and featured posts, for the home page's Writing section,
	// and each project's own, for its section. Subjects are named off the tree
	// the page renders, so a link never names what the page leaves out.
	const publishedPosts = await listPublishedPosts(
		profile.id,
		profile.user_id,
		subjectLabels(visible, versionId)
	);
	const posts = pickTeasers(publishedPosts);

	return {
		posts,
		projectPosts: postsByProject(publishedPosts),
		blogHref: posts.length
			? `/p/${encodeURIComponent(profile.slug ?? slug)}/portfolio/blog` +
				(accessResult.accessType === 'token' && token ? `?t=${encodeURIComponent(token)}` : '')
			: null,
		// The layout without the button prints no phone number (SEC-012).
		profile: gated?.profile ?? { ...visible, phone_number: null },
		contact: gated?.contact ?? null,
		// Private columns the theme chose to print in its footer; read off the
		// full row, since the page profile carries none of them.
		business: portfolioBusiness(profile, theme, versionId),
		accessToken: accessResult.accessType === 'token' ? token : null,
		theme,
		locale: translator.locale,
		versionId: versionId ?? null,
		accessType: accessResult.accessType,
		page,
		homeHref: hrefs?.home ?? null,
		cvHref: hrefs?.cv ?? null,
		// What a link to a featured work's own page carries: see work/[work].
		workQuery: portfolioQuery(url, owner, accessResult.accessType === 'token' ? token : null),
		seo: portfolioSeoUrls(theme.config, getBaseUrl(), profile.slug ?? slug)
	};
};
