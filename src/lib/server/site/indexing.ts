/**
 * Whether search engines may index this deployment's public site, and the
 * origin its pages call their own.
 *
 * The same shape as `registrationOpen()`, for the same reason: a release goes
 * to every environment, and "may Google list this box" is a decision per box.
 * Dev and preview serve the same pages as production under other hostnames,
 * and a preview page in a search result is a second, staler copy of the site
 * with a login that does not work for the people who find it.
 *
 * **Defaults to off.** A box that forgets the flag stays out of the index,
 * which costs a day once someone notices; the other default puts a test
 * environment in front of strangers.
 *
 * It covers the site's own pages (the front page, pricing, download, the
 * guide, the legal texts). A public profile under `/p/` decides for itself, as
 * it did before this existed.
 */

import { getEnv } from '#lib/tools/get-env.ts';

export function siteIndexingOn(): boolean {
	const raw = String(getEnv('SJS_SITE_INDEXING', 'false')).trim().toLowerCase();
	return raw === 'true' || raw === '1' || raw === 'yes';
}

/**
 * The public origin, without a trailing slash, or '' when the deployment has
 * not said. Canonical links and the sitemap are absolute, and the request's
 * own host is the wrong source for them: behind the proxy it can be an
 * internal name, and `www` and the bare domain would each call themselves
 * canonical.
 */
export function siteOrigin(): string {
	return String(getEnv('SJS_APP_URL_HOST', '')).trim().replace(/\/+$/, '');
}
