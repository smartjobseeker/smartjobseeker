/**
 * The portfolio's blog: what every page of it shares.
 *
 * The blog is a section of the portfolio site, not a site of its own
 * (planning/BLOG.md in sjs-ops), so it opens for whoever may open the
 * portfolio, with the same version and theme (server/profile/portfolio-site.ts),
 * and wears the theme's colours and fonts. A visitor who came in with a share
 * link keeps it on every link inside the blog.
 */

import { resolvePortfolioSite, siteSubjectLabels } from '#lib/server/profile/portfolio-site.ts';
import { pageProfile } from '#lib/server/profile/page-profile.ts';
import { getProfilePhotoUrl } from '#lib/utils/profile-photo-url.ts';
import { getBaseUrl } from '#lib/server/utils/export-url-builder.ts';
import type { LayoutServerLoad } from './$types';

export const load: LayoutServerLoad = async ({
	params,
	url,
	locals,
	cookies,
	getClientAddress
}) => {
	const site = await resolvePortfolioSite({
		slug: params.slug,
		url,
		locals,
		cookies,
		getClientAddress
	});
	const { profile, owner, token, versionId, theme } = site;
	// Name, title and photo as the site prints them: an anonymous version
	// prints none of the three, and neither does its blog.
	const shown = pageProfile(profile, versionId);
	const slug = profile.slug ?? params.slug;

	// For the page loads under this one, which read the posts. Not in the data
	// below: that is written into the page, and a blog's readers have no use
	// for its owner's account id or the profile's number.
	locals.blogOwner = { profileId: profile.id, userId: profile.user_id };

	return {
		blog: {
			owner,
			slug,
			// A share link is kept on every link inside the blog, or the next
			// click would land a visitor who has no other way in on a 404.
			token: site.access.accessType === 'token' ? token : null,
			// Search engines only ever see a site that is published: anything
			// reached through a link or a preview is noindex whatever its posts say.
			sitePublic: !!profile.public_portfolio_theme_id && !!profile.public_portfolio_version_id,
			appUrl: getBaseUrl().replace(/\/+$/, ''),
			theme,
			// What a post's "about" line may say: see server/posts/subject-labels.ts.
			subjectLabels: siteSubjectLabels(site),
			identity: {
				name: (shown.name as string | null) ?? null,
				title: (shown.title as string | null) ?? null,
				photoUrl: getProfilePhotoUrl(shown)
			}
		}
	};
};
