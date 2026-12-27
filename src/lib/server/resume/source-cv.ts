/**
 * The CV a new profile was made from, as the create form names it.
 */
import { sql } from 'drizzle-orm';
import { queryRawDirect } from '#lib/server/db/index.ts';
import { notReferencedCondition } from '#lib/server/uploads/reap.ts';

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** The title an uploaded CV is stored under, which is what says whose it is: `files` has no owner. */
export function cvUploadTitle(user: { id: string; email?: string | null }): string {
	return `CV Upload - ${user.email || user.id}`;
}

/**
 * `fileId` when it is a CV this user just uploaded, that nothing uses yet. A
 * source CV is kept for as long as its profile, so any other file named here
 * would outlive its own owner's delete (SEC-035).
 */
export async function ownUploadedCv(
	fileId: string | null,
	user: { id: string; email?: string | null }
): Promise<string | undefined> {
	if (!fileId || !UUID_RE.test(fileId)) return undefined;
	const [file] = await queryRawDirect<{ id: string }>(sql`
		SELECT id FROM files
		 WHERE id = ${fileId}::uuid
		   AND title = ${cvUploadTitle(user)}
		   AND ${await notReferencedCondition()}
	`);
	return file?.id;
}
