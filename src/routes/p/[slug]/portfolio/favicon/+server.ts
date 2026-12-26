/**
 * A published portfolio's favicon, at an address that does not change.
 *
 * The page links its icon by the id of the picture (`/assets/<id>`), which is
 * new with every upload. That is right for the page and useless for anything
 * that asks a site for `/favicon.ico` without reading the page: feed readers,
 * search engines, link previews. A portfolio served from its owner's own
 * domain sends those two addresses here, so they get the owner's icon and not
 * the app's.
 *
 * Only for a site that is published, and only its published theme: this is
 * asked for without a share token or a key, so it answers what any visitor
 * of the public page is shown and nothing else: none for an anonymous version,
 * whose page shows none (`anonymousTheme`). No icon is a 404, not the
 * app's icon: on such a domain `/favicon.svg` may lead straight back here.
 */

import { error, redirect } from '@sveltejs/kit';
import { and, eq, isNull } from 'drizzle-orm';
import { db } from '#lib/server/db/index.ts';
import { profiles } from '#lib/server/db/schema.ts';
import { isAnonymousVersion } from '#lib/server/profile/anonymity.ts';
import { publicPagesClosed } from '#lib/server/profile/access-control.ts';
import { getPortfolioThemeById } from '#lib/server/profile/portfolio-themes.ts';
import { assetUrl } from '#lib/presentation-templates.ts';
import type { RequestHandler } from './$types';

const COLUMNS = {
	id: true,
	user_id: true,
	public_portfolio_theme_id: true,
	public_portfolio_version_id: true
} as const;

export const GET: RequestHandler = async ({ params, setHeaders }) => {
	// By slug, and by number only for a profile that has no slug: see
	// getProfileForPublicPage, which the page itself is found with.
	const profile =
		(await db.query.profiles.findFirst({
			where: eq(profiles.slug, params.slug),
			columns: COLUMNS
		})) ??
		(/^[1-9]\d{0,14}$/.test(params.slug)
			? await db.query.profiles.findFirst({
					where: and(eq(profiles.id, Number(params.slug)), isNull(profiles.slug)),
					columns: COLUMNS
				})
			: undefined);
	if (!profile || (await publicPagesClosed(profile.user_id))) throw error(404, 'Not found');
	if (!profile.public_portfolio_theme_id || !profile.public_portfolio_version_id) {
		throw error(404, 'Not found');
	}

	if (await isAnonymousVersion(profile.id, profile.public_portfolio_version_id)) {
		throw error(404, 'Not found');
	}

	const theme = await getPortfolioThemeById(profile.id, profile.public_portfolio_theme_id);
	const icon = assetUrl(theme?.config.assets?.favicon);
	if (!icon) throw error(404, 'Not found');

	// Short, because the picture behind it changes when the owner uploads
	// another one; the picture itself is cached for a year under its own id.
	setHeaders({ 'Cache-Control': 'public, max-age=3600' });
	redirect(302, icon);
};
