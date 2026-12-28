/**
 * The storage-budget check for a store that knows the profile but not the
 * account: a certificate's file, an activity entry's attachment.
 *
 * The budget is the account's (`requireStorageQuota`, measured over all its
 * profiles), so this finds the profile's owner and asks for the bytes the
 * store adds. A replacement adds only the difference, since the file it
 * replaces is reaped after.
 */
import { eq, sql, type SQL } from 'drizzle-orm';
import { dbDirect as db } from '#lib/server/db/index.ts';
import { files, profiles } from '#lib/server/db/schema.ts';
import { requireStorageQuota } from '#lib/server/billing/require-storage-quota.ts';

/**
 * One store at a time for this account, until `tx` ends: two at once could each
 * fit a budget that together they break. The reading after it sees whatever
 * the one before committed.
 */
export async function lockStorageBudget(
	tx: { execute(query: SQL): PromiseLike<unknown> },
	userId: string
): Promise<void> {
	await tx.execute(sql`SELECT pg_advisory_xact_lock(hashtext(${`media-quota:${userId}`}))`);
}

/** Throws SvelteKit's 403 when the profile's account has no room for `bytes`. */
export async function requireProfileStorageRoom(
	profileId: number,
	bytes: number,
	replacedFileId: string | null = null
): Promise<void> {
	const [owner] = await db
		.select({ userId: profiles.user_id })
		.from(profiles)
		.where(eq(profiles.id, profileId))
		.limit(1);
	if (!owner?.userId) return;
	let freed = 0;
	if (replacedFileId) {
		const [old] = await db
			.select({ size: files.filesize })
			.from(files)
			.where(eq(files.id, replacedFileId))
			.limit(1);
		freed = old?.size ?? 0;
	}
	await requireStorageQuota(owner.userId, Math.max(0, bytes - freed));
}
