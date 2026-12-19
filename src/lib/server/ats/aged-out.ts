/**
 * Postings a sweep should not bring back.
 *
 * The prune deletes an unpromoted posting published more than 120 days ago,
 * and a board goes on listing it for as long as the opening is open. So the
 * sweep that followed the prune inserted every one of them again: on dev,
 * 88,181 of 88,473 pruned postings were back within 26 hours, and the 120-day
 * limit held for the hour between the prune and the fetch.
 *
 * The rule is now applied where the rows come in. A listed posting past the
 * limit is written only when we still hold its row: a promoted posting (some
 * profile matched it, so it stays while it is open) or one the next prune has
 * yet to take. A posting with no publication date has no age and is kept, as
 * the prune keeps it.
 */
export function dropAgedOut<T extends { externalId: string; publishedAt: Date | null }>(
	postings: T[],
	/** External ids of this board's rows that are already past the limit. */
	held: ReadonlySet<string>,
	maxAgeDays: number,
	now: Date = new Date()
): T[] {
	const cutoff = now.getTime() - maxAgeDays * 24 * 60 * 60 * 1000;
	return postings.filter(
		(p) => !p.publishedAt || p.publishedAt.getTime() >= cutoff || held.has(p.externalId)
	);
}
