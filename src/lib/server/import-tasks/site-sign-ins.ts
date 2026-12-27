/**
 * Which job sites a device's browser is signed in to, as far as we know.
 *
 * Nothing on the server can see a session: it is a cookie in the browser on the
 * user's device. What a run finds there is all there is to go by, so runs write
 * it down and the task's page reads it, to ask for a sign-in before the first
 * run instead of halfway through it.
 */
import { and, eq } from 'drizzle-orm';
import { dbDirect as db } from '#lib/server/db/index.ts';
import { site_sign_ins } from '#lib/server/db/schema.ts';

export interface SignInPlace {
	profileId: number;
	platformId: number;
	/** The device, by its `api_keys.id`. */
	apiKeyId: number;
}

/** Write down what a run just found: signed in there, or not. */
export async function noteSignIn(place: SignInPlace, signedIn: boolean): Promise<void> {
	if (signedIn) {
		const signed_in_at = new Date();
		await db
			.insert(site_sign_ins)
			.values({
				profile_id: place.profileId,
				platform_id: place.platformId,
				api_key_id: place.apiKeyId,
				signed_in_at
			})
			.onConflictDoUpdate({
				target: [site_sign_ins.profile_id, site_sign_ins.platform_id, site_sign_ins.api_key_id],
				set: { signed_in_at }
			});
		return;
	}
	await db
		.delete(site_sign_ins)
		.where(
			and(
				eq(site_sign_ins.profile_id, place.profileId),
				eq(site_sign_ins.platform_id, place.platformId),
				eq(site_sign_ins.api_key_id, place.apiKeyId)
			)
		);
}

/** The devices, by `api_keys.id`, where this profile is signed in to the site. */
export async function signedInDevices(profileId: number, platformId: number): Promise<number[]> {
	const rows = await db
		.select({ apiKeyId: site_sign_ins.api_key_id })
		.from(site_sign_ins)
		.where(and(eq(site_sign_ins.profile_id, profileId), eq(site_sign_ins.platform_id, platformId)));
	return rows.map((row) => row.apiKeyId);
}
