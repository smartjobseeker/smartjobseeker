/**
 * Per-link scrape-run cap for demo users.
 *
 * Each demo link can set a `max_runs` ceiling so a single demo can't drain the
 * host's credits or pound their device beyond the device-rate budget. The count
 * is kept on the link (`runs_used`), out of the visitor's reach: counting the
 * runs on record gave them back to whoever deleted the search.
 */

import { and, eq, isNull, lt, or, sql } from 'drizzle-orm';
import { dbDirect as db } from '#lib/server/db/index.ts';
import { demo_links } from '#lib/server/db/schema.ts';

export type DemoRunResult = { taken: true } | { taken: false; max: number };

/**
 * Count one run against a demo user's link, unless it has had them all. Check
 * and count are one statement, so two runs started at once cannot both be the
 * last one. Call it in the transaction that records the run (`tx`), so a run
 * that is not recorded is not counted either.
 *
 * A demo user without a link, or with one that sets no limit, may always run.
 */
export async function takeDemoRun(
	demoUserId: string,
	tx: Pick<typeof db, 'update' | 'select'>
): Promise<DemoRunResult> {
	const counted = await tx
		.update(demo_links)
		.set({ runs_used: sql`${demo_links.runs_used} + 1` })
		.where(
			and(
				eq(demo_links.demo_user_id, demoUserId),
				or(isNull(demo_links.max_runs), lt(demo_links.runs_used, demo_links.max_runs))
			)
		)
		.returning({ id: demo_links.id });
	if (counted.length > 0) return { taken: true };

	const [link] = await tx
		.select({ max: demo_links.max_runs })
		.from(demo_links)
		.where(eq(demo_links.demo_user_id, demoUserId));
	return link?.max == null ? { taken: true } : { taken: false, max: link.max };
}
