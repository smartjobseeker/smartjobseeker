/**
 * The list of people who asked to be taken out of job postings: keeping it,
 * and handing it to whatever writes a posting.
 *
 * What an entry matches, and what a posting looks like without it, is in
 * ./person-removal.ts. This module is the database side of that: the rows,
 * and one compiled list per process that the imports can ask for on every
 * posting without a query each time.
 *
 * No request types in here: the worker's imports reach it.
 */

import { desc, eq } from 'drizzle-orm';
import { dbDirect as db } from '#lib/server/db/index.ts';
import { posting_removals } from '#lib/server/db/schema.ts';
import {
	buildRemover,
	cleanEntry,
	isEmptyEntry,
	type RemovalEntry,
	type Remover
} from './person-removal.ts';

export type PostingRemoval = typeof posting_removals.$inferSelect;

export async function listRemovals(): Promise<PostingRemoval[]> {
	return db.select().from(posting_removals).orderBy(desc(posting_removals.date_created));
}

/**
 * Put a request on the list. Values that cannot be matched safely are left
 * out (`entryProblem` says which and why), and a request with nothing left
 * is refused: null.
 */
export async function addRemoval(
	entry: Partial<RemovalEntry>,
	by: { adminUserId: string | null; note?: string | null }
): Promise<PostingRemoval | null> {
	const cleaned = cleanEntry(entry);
	if (isEmptyEntry(cleaned)) return null;
	const [row] = await db
		.insert(posting_removals)
		.values({
			created_by: by.adminUserId,
			names: cleaned.names,
			emails: cleaned.emails,
			phones: cleaned.phones,
			texts: cleaned.texts,
			note: by.note?.trim().slice(0, 500) || null
		})
		.returning();
	forgetCachedRemover();
	return row;
}

/**
 * Take a request off the list, for a person who asks for that too. What was
 * removed from the postings stays removed; the next import may bring it back.
 */
export async function deleteRemoval(id: number): Promise<boolean> {
	const res = await db.delete(posting_removals).where(eq(posting_removals.id, id));
	forgetCachedRemover();
	return (res.rowCount ?? 0) > 0;
}

/**
 * How long a process may go on using the list it read. An import checks every
 * page and every posting, and a query each time would be a query each time
 * for a list that changes a few times a year. The app drops its copy the
 * moment an entry is added; the worker is another process and catches up
 * within this time. What it imported in that minute is found by the pass
 * over what is stored (./apply-removals.ts), which follows every new entry.
 */
export const REMOVER_TTL_MS = 60 * 1000;

let cached: { remover: Remover; readAt: number } | null = null;

export function forgetCachedRemover(): void {
	cached = null;
}

/** The list as it stands, compiled, from memory when it was read a moment ago. */
export async function currentRemover(now: number = Date.now()): Promise<Remover> {
	if (cached && now - cached.readAt < REMOVER_TTL_MS) return cached.remover;
	const rows = await db
		.select({
			names: posting_removals.names,
			emails: posting_removals.emails,
			phones: posting_removals.phones,
			texts: posting_removals.texts
		})
		.from(posting_removals);
	const remover = buildRemover(rows);
	cached = { remover, readAt: now };
	return remover;
}
