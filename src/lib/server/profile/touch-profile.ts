import { dbDirect as db } from '#lib/server/db/index.ts';
import { eq } from 'drizzle-orm';
import { profiles } from '#lib/server/db/schema.ts';

/**
 * Bump the profile's `date_updated` so downstream consumers know the profile
 * changed. Child-record edits (skills, work experiences, languages, interview
 * stories, cheat sheets, etc.) live in their own tables and don't otherwise
 * touch the parent row — but the matcher's `collected_data` staleness check
 * keys off `profiles.date_updated`, so without this a child edit would keep
 * scoring against a stale profile snapshot. Call after any successful
 * child-record mutation.
 *
 * It bumps `printed_updated` too, which says a stored resume or CV PDF may no
 * longer match what the profile prints. A caller whose change never prints
 * (posts, letters, answers, stories, cheat sheets) passes `printed: false`.
 * The default is the safe side: a new caller that forgets marks PDFs out of
 * date once too often, rather than never.
 */
export async function touchProfile(
	profileId: number,
	{ printed = true }: { printed?: boolean } = {}
): Promise<void> {
	const now = new Date();
	await db
		.update(profiles)
		.set(printed ? { date_updated: now, printed_updated: now } : { date_updated: now })
		.where(eq(profiles.id, profileId));
}
