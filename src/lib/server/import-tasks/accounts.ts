/**
 * The account on a job site that an import task signs in with, and the device
 * it may be used on.
 */
import { and, eq } from 'drizzle-orm';
import { dbDirect as db } from '#lib/server/db/index.ts';
import { api_keys, platform_credentials, platform_profiles } from '#lib/server/db/schema.ts';
import { hasCredentialAccess } from '#lib/server/credential-shares.ts';

/**
 * The per-profile row behind `search_tasks.platform_profile_id`, found or made.
 *
 * The pickers speak in `platform_credentials.id`, which is user-wide. Each
 * profile keeps its own sign-in state (`status`, `last_login_at`,
 * `login_error`) for that same account, one row per profile and account, so
 * the state adds up on one row instead of on a new one per task.
 */
export async function bindAccountToProfile(
	profileId: number,
	platformId: number | null,
	credentialId: number
): Promise<number> {
	const existing = await db.query.platform_profiles.findFirst({
		where: and(
			eq(platform_profiles.profile_id, profileId),
			eq(platform_profiles.platform_credential_id, credentialId)
		),
		columns: { id: true }
	});
	if (existing) return existing.id;

	const [created] = await db
		.insert(platform_profiles)
		.values({
			profile_id: profileId,
			platform_id: platformId,
			platform_credential_id: credentialId,
			status: 'active',
			date_created: new Date()
		})
		.returning({ id: platform_profiles.id });
	return created.id;
}

/** Save an account the user typed: a username, never a password. */
export async function addAccount(
	userId: string,
	platformId: number,
	username: string
): Promise<number> {
	const [created] = await db
		.insert(platform_credentials)
		.values({
			user_id: userId,
			platform_id: platformId,
			username,
			date_created: new Date(),
			date_updated: new Date()
		})
		.returning({ id: platform_credentials.id });
	return created.id;
}

/** Whether this user may use the account, and it is one on this site. */
export async function accountUsable(
	credentialId: number,
	platformId: number,
	userId: string
): Promise<boolean> {
	if (!(await hasCredentialAccess(credentialId, userId))) return false;
	const credential = await db.query.platform_credentials.findFirst({
		where: and(
			eq(platform_credentials.id, credentialId),
			eq(platform_credentials.platform_id, platformId)
		),
		columns: { id: true }
	});
	return !!credential;
}

/**
 * Whether a device may run a task that signs in with this account.
 *
 * A credential a contact shared only runs on a device of that contact: cookies,
 * address and fingerprint belong together. One's own runs on any device.
 */
export async function deviceFitsAccount(
	platformProfileId: number | null,
	deviceId: number | null,
	userId: string
): Promise<'fits' | 'needs_device' | 'wrong_device'> {
	if (platformProfileId === null) return 'fits';
	const binding = await db.query.platform_profiles.findFirst({
		where: eq(platform_profiles.id, platformProfileId),
		columns: { id: true },
		with: {
			platform_credential: { columns: { user_id: true } }
		}
	});
	const owner = binding?.platform_credential?.user_id ?? null;
	if (!owner || owner === userId) return 'fits';
	if (deviceId === null) return 'needs_device';

	const device = await db.query.api_keys.findFirst({
		where: eq(api_keys.id, deviceId),
		columns: { id: true, user_id: true }
	});
	return device?.user_id === owner ? 'fits' : 'wrong_device';
}
