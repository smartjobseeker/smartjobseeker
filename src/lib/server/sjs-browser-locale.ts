/**
 * The time zone and languages for a browser device that a person sets up
 * through an agent (`set_up_browser`), from what the app knows of them: the
 * time zone they chose, else the one of their profile's location, else the
 * one their own browser reported; the language their own browser reported.
 * The devices page takes both from the browser it runs in instead.
 */

import { and, eq } from 'drizzle-orm';
import { db } from '#lib/server/db/index.ts';
import { profiles, users } from '#lib/server/db/schema.ts';
import { deviceLanguages, deviceTimeZone, type DeviceLocale } from '#lib/sjs-browser-locale.ts';

export async function deviceLocaleFor(userId: string, profileId: number): Promise<DeviceLocale> {
	const [user, profile] = await Promise.all([
		db.query.users.findFirst({ where: eq(users.id, userId), columns: { timezone: true } }),
		db.query.profiles.findFirst({
			where: and(eq(profiles.id, profileId), eq(profiles.user_id, userId)),
			columns: { location_timezone: true, browser_timezone: true, browser_language: true }
		})
	]);
	const timezone =
		[user?.timezone, profile?.location_timezone, profile?.browser_timezone]
			.map(deviceTimeZone)
			.find((zone) => zone !== null) ?? null;
	return { timezone, languages: deviceLanguages([profile?.browser_language]) };
}
