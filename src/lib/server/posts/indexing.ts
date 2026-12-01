/**
 * Whether a search engine is told it may index a post.
 *
 * Every plan can publish; only a plan whose limits say `indexablePosts` can be
 * indexed, and then only the posts the owner switched on (planning/BLOG.md,
 * Decisions). What a spammer wants from a free host is an indexed page with
 * followed links on a trusted domain, so the gate sits on indexing rather than
 * on publishing: a noindex post with nofollow links is worth nothing to them
 * and as much as ever to a job seeker linking it from a CV.
 *
 * The plan is read at request time, never copied onto the post, so a plan that
 * lapses puts its posts back to noindex at once and paying again restores
 * them, with the owner's own choice kept on the row throughout.
 */

import { PLAN_LIMITS } from '#lib/server/billing/plans.ts';
import { getActiveSubscription } from '#lib/server/billing/subscription.ts';

/** Whether this account's plan lets a post be offered to search engines. */
export async function planAllowsIndexing(userId: string | null): Promise<boolean> {
	if (!userId) return false;
	const { plan } = await getActiveSubscription(userId);
	return PLAN_LIMITS[plan]?.indexablePosts ?? false;
}

/** Whether one post may be indexed: published, switched on, and a plan that allows it. Pure. */
export function postIsIndexable(
	post: { status: string; indexable: boolean },
	planAllows: boolean
): boolean {
	return planAllows && post.status === 'published' && post.indexable;
}

/** The `X-Robots-Tag` and `<meta name="robots">` value for a page. Pure. */
export function robotsValue(indexable: boolean): string {
	return indexable ? 'index, follow' : 'noindex, nofollow';
}
