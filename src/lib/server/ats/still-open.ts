/**
 * Asking the site whether a posting is still open, right before it is imported.
 *
 * A board that lists everything it has closes a posting by leaving it out, and
 * the sweep sees that. Himalayas and Jobicy list only what is new, and a job
 * there can close within hours (one did between two reads on 2026-12-31), so
 * for those the corpus alone is not enough to go by.
 */
import { dbDirect as db, eq } from '#lib/server/db/index.ts';
import { ats_boards, ats_postings } from '#lib/server/db/schema.ts';
import { FETCHERS, type AtsProvider } from './index.js';

export class PostingClosedError extends Error {
	constructor() {
		super('Closed on the site since');
		this.name = 'PostingClosedError';
	}
}

/**
 * Throws `PostingClosedError`, and closes the posting in the corpus, when the
 * site says it is closed. No answer is no reason to hold back a job.
 */
export async function assertStillOpen(posting: {
	id: number;
	board_id: number;
	external_id: string;
}): Promise<void> {
	const [board] = await db
		.select({ provider: ats_boards.provider })
		.from(ats_boards)
		.where(eq(ats_boards.id, posting.board_id))
		.limit(1);
	const fetcher = board && FETCHERS[board.provider as AtsProvider];
	if (!fetcher?.checkPostings) return;
	try {
		const { closed } = await fetcher.checkPostings([posting.external_id]);
		if (!closed.includes(posting.external_id)) return;
	} catch (err) {
		console.warn(
			`[ats] Could not ask ${board.provider} about ${posting.external_id}:`,
			err instanceof Error ? err.message : err
		);
		return;
	}
	await db
		.update(ats_postings)
		.set({ closed_at: new Date() })
		.where(eq(ats_postings.id, posting.id));
	throw new PostingClosedError();
}
