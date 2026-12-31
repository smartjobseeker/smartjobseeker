import { dbDirect as db } from '#lib/server/db/index.ts';
import { and, eq, inArray, sql } from 'drizzle-orm';
import {
	capability_edits,
	capability_requests,
	notifications,
	profile_versions,
	profiles
} from '#lib/server/db/schema.ts';

/**
 * Whether anything an open page shows has changed, in a few numbers.
 *
 * A page with the Recent Changes feed open sits beside an agent that is filing
 * proposals into it, and the bell sits beside tabs that mark things read. None
 * of those writes reach a page that is already drawn, so the page asks this
 * every few seconds and reloads only when the answer moves. It is cheap on
 * purpose: counts and maxima on indexed columns, nothing rendered.
 *
 * Each part is opaque to the client, which only compares it with the last one.
 * What goes in it is whatever moves when the thing changes: a new row moves the
 * max id, a decision moves `decided_at`, an undo moves `reverted_at`, and
 * marking read moves the unread count.
 */
export interface LiveStamp {
	/** Unread notifications, for the bell's badge. */
	unread: number;
	/** Moves when a notification arrives or is read. */
	notifications: string;
	/** Moves when a request or a logged change on the selected profile does. Null without one. */
	changes: string | null;
	/**
	 * Moves only when an agent's change lands on the selected profile (one the
	 * assistant or an MCP client made, approved or not) or a change is undone:
	 * not when a proposal is merely filed, which leaves every record as it was,
	 * and not when the user types, whose page already shows what it saved.
	 * An open editor follows this one (`applied-change.svelte.ts`), and so does
	 * a text's version timeline, for a version a connected app writes
	 * (`ConversationTimeline`). Null without a profile.
	 */
	applied: string | null;
	/**
	 * Moves when what the selected profile's resumes and CVs print does: an
	 * entry, a tag, a translation, a wording or the basics (`printed_updated`,
	 * which also tells a stored PDF it is out of date, `pdf-freshness.ts`), or a
	 * version's own settings. Whoever made the change, the user included: the
	 * CV preview reloads on it (`/profile/preview`). Null without a profile.
	 */
	printed: string | null;
}

export async function readLiveStamp(userId: string, profileId: number | null): Promise<LiveStamp> {
	const [bell, feed] = await Promise.all([
		db
			.select({
				unread: sql<number>`count(*) filter (where ${notifications.read_at} is null)::int`,
				last: sql<number | null>`max(${notifications.id})`
			})
			.from(notifications)
			.where(eq(notifications.user_id, userId)),
		profileId === null ? null : readChanges(userId, profileId)
	]);

	const unread = Number(bell[0]?.unread ?? 0);
	return {
		unread,
		notifications: `${unread}:${bell[0]?.last ?? 0}`,
		changes: feed?.changes ?? null,
		applied: feed?.applied ?? null,
		printed: feed?.printed ?? null
	};
}

/**
 * The feed's part, for a profile the user owns.
 *
 * The profile id comes from a cookie, so ownership is part of the query rather
 * than a lookup ahead of it: a profile that is not theirs reads as empty.
 */
async function readChanges(
	userId: string,
	profileId: number
): Promise<{ changes: string; applied: string; printed: string }> {
	const owned = db
		.select({ id: profiles.id })
		.from(profiles)
		.where(and(eq(profiles.id, profileId), eq(profiles.user_id, userId)));

	const [requests, edits, printed] = await Promise.all([
		db
			.select({
				pending: sql<number>`count(*) filter (where ${capability_requests.status} = 'pending')::int`,
				last: sql<number | null>`max(${capability_requests.id})`,
				decided: sql<string | null>`max(${capability_requests.decided_at})::text`
			})
			.from(capability_requests)
			.where(inArray(capability_requests.profile_id, owned)),
		db
			.select({
				last: sql<number | null>`max(${capability_edits.id})`,
				// The agents' alone: the page's own saves are logged too (`write.ts`
				// records every write), and following those would reload an editor
				// after each of its own keystrokes reached the server.
				lastByAgent: sql<
					number | null
				>`max(${capability_edits.id}) filter (where ${capability_edits.source} <> 'ui')`,
				reverted: sql<string | null>`max(${capability_edits.reverted_at})::text`,
				// A save that joins the session before it moves no id.
				joined: sql<string | null>`max(${capability_edits.date_updated})::text`
			})
			.from(capability_edits)
			.where(inArray(capability_edits.profile_id, owned)),
		db
			.select({
				profile: sql<string | null>`max(${profiles.printed_updated})::text`,
				versions: sql<
					string | null
				>`(select max(${profile_versions.date_updated}) from ${profile_versions} where ${profile_versions.profile_id} = ${profileId})::text`
			})
			.from(profiles)
			.where(and(eq(profiles.id, profileId), eq(profiles.user_id, userId)))
	]);

	const r = requests[0];
	const e = edits[0];
	const join = (parts: unknown[]) => parts.map((part) => part ?? '').join(':');
	return {
		changes: join([profileId, r?.pending, r?.last, r?.decided, e?.last, e?.reverted, e?.joined]),
		applied: join([profileId, e?.lastByAgent, e?.reverted]),
		printed: join([profileId, printed[0]?.profile, printed[0]?.versions])
	};
}
