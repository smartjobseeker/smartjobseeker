/** Deleting an application, from its own page and from the list. */

import { dbDirect as db } from '#lib/server/db/index.ts';
import { and, eq } from 'drizzle-orm';
import { applications } from '#lib/server/db/schema.ts';
import { pruneUnlinkedPeople } from './people.ts';

/**
 * Delete it with everything on it, and the people who were on it alone.
 * Returns false when the id is not this profile's.
 */
export async function deleteApplication(id: number, profileId: number): Promise<boolean> {
	const deleted = await db
		.delete(applications)
		.where(and(eq(applications.id, id), eq(applications.profile_id, profileId)))
		.returning({ id: applications.id });
	if (deleted.length === 0) return false;
	await pruneUnlinkedPeople(profileId);
	return true;
}
