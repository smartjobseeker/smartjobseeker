import { error } from '@sveltejs/kit';
import { and, eq } from 'drizzle-orm';
import { dbDirect as db } from '#lib/server/db/index.ts';
import { applications, profiles } from '#lib/server/db/schema.ts';
import { parseIntParam } from '#lib/server/utils/api-helpers.ts';

/**
 * The application a people route is asked through, and its profile, when the
 * signed-in user owns it. Any other id is a 404, the same as one that is not
 * there.
 */
export async function requireOwnedApplication(
	rawId: string,
	userId: string
): Promise<{ applicationId: number; profileId: number }> {
	const applicationId = parseIntParam(rawId, 'application');
	const [row] = await db
		.select({ profileId: applications.profile_id })
		.from(applications)
		.innerJoin(profiles, eq(profiles.id, applications.profile_id))
		.where(and(eq(applications.id, applicationId), eq(profiles.user_id, userId)));
	if (!row) error(404, 'Application not found');
	return { applicationId, profileId: row.profileId };
}
