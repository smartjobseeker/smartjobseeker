/**
 * What a page under `/p/` tells search engines, as the `X-Robots-Tag` header,
 * which a PDF can carry as well.
 */
import { planAllowsIndexing } from '#lib/server/posts/indexing.ts';

/** Nothing of it: a share link, a preview, a page on a plan without indexing. */
export const NOT_FOR_SEARCH = 'noindex, nofollow';

/**
 * The header for a page, or null when it needs none. A published page may be
 * listed on a plan that may have posts in search engines, and on no other: a
 * listed page with followed links on this domain is what a spammer wants a free
 * account for (server/posts/indexing.ts). Anyone with the address can open it
 * either way.
 */
export async function publicPageRobots(
	ownerId: string | null,
	published: boolean
): Promise<string | null> {
	return published && (await planAllowsIndexing(ownerId)) ? null : NOT_FOR_SEARCH;
}
