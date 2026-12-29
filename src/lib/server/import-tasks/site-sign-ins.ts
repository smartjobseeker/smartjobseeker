/**
 * Which job sites a device's browser is signed in to, as far as we know.
 *
 * Nothing on the server can see a session: it is a cookie in the browser on the
 * user's device. What a run finds there is all there is to go by, so runs write
 * it down and the task's page reads it, to ask for a sign-in before the first
 * run instead of halfway through it.
 */
import { and, eq, exists, or } from 'drizzle-orm';
import { dbDirect as db } from '#lib/server/db/index.ts';
import {
	inbound_emails,
	search_task_runs,
	search_tasks,
	site_sign_ins
} from '#lib/server/db/schema.ts';
import type { DeviceSignIn } from '#lib/import-tasks/sign-in.ts';

export interface SignInPlace {
	profileId: number;
	platformId: number;
	/** The device, by its `api_keys.id`. */
	apiKeyId: number;
}

/** Write down what a run just found, or the user said: signed in there, or not. */
export async function noteSignIn(place: SignInPlace, signedIn: boolean): Promise<void> {
	const found = { signed_in: signedIn, signed_in_at: new Date() };
	await db
		.insert(site_sign_ins)
		.values({
			profile_id: place.profileId,
			platform_id: place.platformId,
			api_key_id: place.apiKeyId,
			...found
		})
		.onConflictDoUpdate({
			target: [site_sign_ins.profile_id, site_sign_ins.platform_id, site_sign_ins.api_key_id],
			set: found
		});
}

/** What was last found on each device. One that nothing looked at is not in it. */
export async function signInsFound(profileId: number, platformId: number): Promise<DeviceSignIn[]> {
	return db
		.select({ apiKeyId: site_sign_ins.api_key_id, signedIn: site_sign_ins.signed_in })
		.from(site_sign_ins)
		.where(and(eq(site_sign_ins.profile_id, profileId), eq(site_sign_ins.platform_id, platformId)));
}

/**
 * Whether this site has asked one of the profile's runs for an emailed code, so
 * the address such mail can be forwarded to is worth showing.
 */
export async function hasAskedForCode(profileId: number, platformId: number): Promise<boolean> {
	const [run] = await db
		.select({ id: search_task_runs.id })
		.from(search_task_runs)
		.innerJoin(search_tasks, eq(search_tasks.id, search_task_runs.search_task_id))
		.where(
			and(
				eq(search_tasks.profile_id, profileId),
				eq(search_tasks.platform_id, platformId),
				or(
					eq(search_task_runs.failure_kind, 'auth_verification'),
					exists(
						db
							.select({ id: inbound_emails.id })
							.from(inbound_emails)
							.where(eq(inbound_emails.run_id, search_task_runs.id))
					)
				)
			)
		)
		.limit(1);
	return !!run;
}
