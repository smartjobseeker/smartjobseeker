/**
 * How many bytes of stored files an account holds: what its storage budget
 * (`requireStorageQuota`) is measured against.
 *
 * The account's files are the ones `collectUserFileRefs` finds, the list that
 * erasing the account deletes. `files` has no owner column, so a file belongs
 * to an account only through whatever row points at it, and that list is the
 * one place that knows every kind. Reusing it means a new kind of file joins
 * the budget the day it joins erasure, which it has to anyway. When this used
 * to be counted per feature, only the media library was, and certificates,
 * activity attachments, CVs and feedback screenshots were stored without limit.
 *
 * Two kinds are left out, because the app makes them and the user did not
 * send them in:
 * - profile export archives: an account's own data handed back to it, which a
 *   full budget must never refuse;
 * - media renditions: resized copies of an original that is counted already.
 */
import { sql } from 'drizzle-orm';
import { queryRawDirect } from '#lib/server/db/index.ts';
import { collectUserFileRefs } from './reap.ts';

export async function accountStoredBytes(userId: string): Promise<number> {
	const { fileIds } = await collectUserFileRefs(userId);
	if (fileIds.length === 0) return 0;
	const [row] = await queryRawDirect<{ bytes: number }>(sql`
		SELECT coalesce(sum(filesize), 0)::float8 AS bytes
		  FROM files
		 WHERE id = ANY(${`{${fileIds.join(',')}}`}::uuid[])
		   AND NOT EXISTS (SELECT 1 FROM profile_exports e WHERE e.file_id = files.id)
		   AND NOT EXISTS (SELECT 1 FROM media_renditions r WHERE r.file_id = files.id)
	`);
	return row?.bytes ?? 0;
}
