/**
 * Storing documents within what the plan takes, one store at a time per account.
 */
import { createSlots } from '#lib/server/utils/slots.ts';
import { dbDirect, inDirectTransaction } from '#lib/server/db/index.ts';
import { requireDocumentQuota } from '#lib/server/billing/require-document-quota.ts';
import { lockStorageBudget } from '#lib/server/uploads/storage-room.ts';

/**
 * Do `store` when the plan has room for this many bytes of text and new
 * documents, and throw SvelteKit's 403 when it has not. No other store of the
 * account gets in between: several at once would each fit a limit that together
 * they break. Where the bytes depend on what is stored now, give a function: it
 * runs once nobody else can change that. Keep `store` to writing rows, since the account waits for it: a
 * summary by the model comes after.
 */
export function withDocumentRoom<T>(
	userId: string,
	bytes: number | (() => Promise<number>),
	documents: number,
	store: () => Promise<T>
): Promise<T> {
	return inDirectTransaction(async () => {
		await lockStorageBudget(dbDirect, userId);
		const more = typeof bytes === 'number' ? bytes : await bytes();
		await requireDocumentQuota(userId, more, documents);
		return store();
	});
}

/**
 * Uploads whose text is being unpacked and stored. One can hold as much text as
 * the plan has room for, so only two are in memory at once (SEC-008).
 */
export const unpackSlots = createSlots(2);
