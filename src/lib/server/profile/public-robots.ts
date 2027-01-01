/**
 * What a page under `/p/` tells search engines, as the `X-Robots-Tag` header,
 * which a PDF can carry as well.
 */
import { planAllowsIndexing } from '#lib/server/posts/indexing.ts';

/** Nothing of it: a share link, a preview, the owner's own view of it. */
export const NOT_FOR_SEARCH = 'noindex, nofollow';

/**
 * The header for a page, or null when it needs none. A published page may be
 * listed. Its links are followed only on a plan that may have posts in search
 * engines: followed links from this domain are what a spammer wants a free
 * page for (server/posts/indexing.ts).
 */
export async function publicPageRobots(
	ownerId: string | null,
	published: boolean
): Promise<string | null> {
	if (!published) return NOT_FOR_SEARCH;
	return (await planAllowsIndexing(ownerId)) ? null : 'nofollow';
}
