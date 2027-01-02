import type { PageServerLoad } from './$types';
import { dbDirect as db } from '#lib/server/db/index.ts';
import { eq } from 'drizzle-orm';
import { profiles, users } from '#lib/server/db/schema.ts';
import { pickTimezone } from '#lib/server/profile/timezone.ts';
import { readPayFilter } from '#lib/server/salary/pay-fit-store.ts';

export const load: PageServerLoad = async ({ parent }) => {
	const { profileId, user } = await parent();

	const [profile, userRecord, pay] = await Promise.all([
		db.query.profiles.findFirst({
			where: eq(profiles.id, profileId),
			columns: {
				email_digest_enabled: true,
				email_digest_frequency_days: true,
				email_digest_min_score: true,
				email_digest_last_sent_at: true,
				email_digest_preferred_hour: true,
				location_timezone: true,
				browser_timezone: true
			}
		}),
		db.query.users.findFirst({
			where: eq(users.id, user.id),
			columns: { timezone: true, email: true }
		}),
		// Job Preferences', not the digest's: the page only says what it does here.
		readPayFilter(profileId)
	]);

	return {
		pay,
		emailDigest: {
			enabled: profile?.email_digest_enabled ?? false,
			frequency_days: profile?.email_digest_frequency_days ?? 7,
			min_score: profile?.email_digest_min_score ?? 70,
			preferred_hour: profile?.email_digest_preferred_hour ?? 9,
			last_sent_at: profile?.email_digest_last_sent_at?.toISOString() ?? null,
			timezone: pickTimezone(userRecord?.timezone, profile),
			account_email: userRecord?.email ?? user.email
		}
	};
};
