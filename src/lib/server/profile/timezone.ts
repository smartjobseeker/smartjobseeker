/**
 * The clock a profile's owner lives by, for a day or an hour the server fills in.
 */
import { eq } from 'drizzle-orm';
import { today } from '#lib/application-records.ts';
import { db } from '#lib/server/db/index.ts';
import { profiles, users } from '#lib/server/db/schema.ts';

function isTimezone(name: string | null | undefined): name is string {
	if (!name) return false;
	try {
		new Intl.DateTimeFormat('en', { timeZone: name });
		return true;
	} catch {
		return false;
	}
}

/**
 * The first that is a timezone: the one set in the account settings, then the one of the
 * profile's location, which is free text, then their browser's.
 */
export function pickTimezone(
	account: string | null | undefined,
	profile: { location_timezone: string | null; browser_timezone: string | null } | null | undefined
): string | null {
	return [account, profile?.location_timezone, profile?.browser_timezone].find(isTimezone) ?? null;
}

/** Today where this profile's owner is, for a save with no browser behind it. UTC's when unknown. */
export async function profileToday(profileId: number): Promise<string> {
	const [profile] = await db
		.select({
			account: users.timezone,
			location_timezone: profiles.location_timezone,
			browser_timezone: profiles.browser_timezone
		})
		.from(profiles)
		.leftJoin(users, eq(users.id, profiles.user_id))
		.where(eq(profiles.id, profileId));
	const timeZone = pickTimezone(profile?.account, profile);
	if (!timeZone) return today();
	// Swedish writes a date as the column wants it: 2026-10-08.
	return new Intl.DateTimeFormat('sv-SE', { timeZone }).format(new Date());
}
