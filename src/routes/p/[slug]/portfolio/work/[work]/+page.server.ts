/**
 * One featured work's own page: the whole story behind a Selected work card.
 *
 * The home page shows each featured role or project as a card of the same
 * shape (SelectedWorkGrid.svelte), and the card links here. A page of its own
 * rather than a story opening under the cards, so a visitor reads one piece of
 * work at a time and the applicant can send one link to one client.
 *
 * It opens for whoever may open the portfolio, and prints only what the home
 * page already does: the tree is cut down as the home page's is
 * (`homePageProfile`), and a key that names no featured work is a 404, so an
 * address cannot be guessed into a project the site does not feature. The
 * address is the work's featured key and then its name, and only the key is
 * read (`parseWorkSlug`), so renaming the work keeps a sent link working.
 */

import { error } from '@sveltejs/kit';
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
	portfolioQuery
} from '#lib/server/profile/portfolio-pages.ts';
import { hasPrivateCv, themeLayout } from '#lib/portfolio-themes.ts';
import { featuredKey, siteLists } from '#lib/components/PortfolioSite/site-lists.ts';
import { parseWorkSlug, workSlides } from '#lib/components/PortfolioSite/showcase/work-slides.ts';
import { publicPageRobots } from '#lib/server/profile/public-robots.ts';
import type { PageServerLoad } from './$types';

export const load: PageServerLoad = async ({ params, url, locals, cookies, setHeaders }) => {
	const key = parseWorkSlug(params.work);
	if (!key) throw error(404, 'Not found');

	const site = await resolvePortfolioSite({
		slug: params.slug,
		url,
		locals,
		cookies
	});
	const { profile, owner, holdsKey, token, versionId, theme } = site;
	// Only the showcase prints its featured work as cards; the basic layout
	// prints it in full on the page, so it has nothing to link here.
	if (themeLayout(theme.config) !== 'showcase') throw error(404, 'Not found');

	// The same overlays as the home page, in the same order.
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

	const shown = pageProfile(profile, versionId, translator.locale);
	const visible = homePageProfile(shown, versionId);
	const lists = siteLists(visible, versionId);
	const item = lists.featured.find((f) => featuredKey(f) === key);
	if (!item) throw error(404, 'Not found');
	const [work] = workSlides([item], lists.show, lists.work);

	// Reached through a share link or as a preview, a page is noindex as the
	// site is; published, it may be indexed like the home page.
	const published = !!profile.public_portfolio_theme_id && !!profile.public_portfolio_version_id;
	const robots = await publicPageRobots(
		profile.user_id,
		published && site.access.accessType === 'public'
	);
	if (robots) setHeaders({ 'X-Robots-Tag': robots });

	const gated = gatesContact(theme) ? withoutContact(visible) : null;
	const slug = profile.slug ?? params.slug;
	const query = portfolioQuery(url, owner, site.access.accessType === 'token' ? token : null);
	const hrefs = hasPrivateCv(theme.config) && holdsKey ? portfolioHrefs(slug, url, owner) : null;

	return {
		// The tree the frame prints its footer and contact from; the story is `work`.
		profile: gated?.profile ?? visible,
		contact: gated?.contact ?? null,
		business: portfolioBusiness(profile, theme, versionId),
		accessToken: site.access.accessType === 'token' ? token : null,
		theme,
		locale: translator.locale,
		versionId: versionId ?? null,
		work,
		indexable: published && site.access.accessType === 'public',
		// Back to the cards this page was opened from.
		backHref: `/p/${encodeURIComponent(slug)}/portfolio${query}#pf-featured`,
		homeHref: hrefs?.home ?? null,
		cvHref: hrefs?.cv ?? null
	};
};
