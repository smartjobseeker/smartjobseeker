/**
 * Pure decision helpers for the email-digest cycle.
 *
 * The orchestration in worker.ts walks every digest-enabled profile, but the
 * "should we send right now?" and "who are the recipients?" predicates are
 * inputs-out logic that's worth pinning with unit tests — wrong answers
 * here mean digests sent at wrong times or to wrong people.
 */

/** Subset of profile fields that determine digest timing/recipients. */
export interface DigestProfile {
	email_digest_frequency_days: number | null;
	email_digest_last_sent_at: Date | null;
	email_digest_preferred_hour: number | null;
	location_timezone: string | null;
	browser_timezone: string | null;
}

/** Default digest frequency when a profile hasn't set one. */
export const DEFAULT_DIGEST_FREQUENCY_DAYS = 7;
/** Default preferred hour (in user's local timezone). */
export const DEFAULT_DIGEST_PREFERRED_HOUR = 9;

/**
 * Pick the timezone to use for digest timing decisions. User's account-level
 * timezone wins (it's the most explicit), then profile-level location, then
 * the auto-detected browser zone. Returns null if none are set.
 */
export function digestTimezone(
	profile: Pick<DigestProfile, 'location_timezone' | 'browser_timezone'>,
	userTimezone: string | null | undefined
): string | null {
	return userTimezone ?? profile.location_timezone ?? profile.browser_timezone ?? null;
}

/** Local Y/M/D/H of `d` in the given IANA timezone (falls back to UTC). */
function localParts(
	d: Date,
	timezone: string | null
): { year: number; month: number; day: number; hour: number } {
	if (timezone) {
		try {
			const parts = new Intl.DateTimeFormat('en-US', {
				timeZone: timezone,
				year: 'numeric',
				month: '2-digit',
				day: '2-digit',
				hour: 'numeric',
				hour12: false
			}).formatToParts(d);
			const get = (type: string) => parseInt(parts.find((p) => p.type === type)?.value ?? '0', 10);
			return {
				year: get('year'),
				month: get('month'),
				day: get('day'),
				// Some runtimes return "24" for midnight with hour12:false — normalize.
				hour: get('hour') % 24
			};
		} catch {
			// Invalid timezone, fall through to UTC.
		}
	}
	return {
		year: d.getUTCFullYear(),
		month: d.getUTCMonth() + 1,
		day: d.getUTCDate(),
		hour: d.getUTCHours()
	};
}

/**
 * Period index: an integer that increments by 1 each time the user-local
 * clock crosses `preferredHour`. Two timestamps fall in the same period iff
 * they are in the same `[preferredHour, preferredHour+24h)` window in the
 * user's timezone.
 */
function periodIndex(d: Date, preferredHour: number, timezone: string | null): number {
	const { year, month, day, hour } = localParts(d, timezone);
	const dayIdx = Math.floor(Date.UTC(year, month - 1, day) / 86400_000);
	return hour >= preferredHour ? dayIdx : dayIdx - 1;
}

/**
 * True if the digest should be sent **now**.
 *
 * The schedule is anchored to a daily "preferred hour" in the user's timezone.
 * Each calendar day at that hour begins a new period. The digest fires on the
 * first worker poll inside a period whose index is at least `frequency_days`
 * after the period in which the last digest was sent.
 *
 * Concretely, two gates:
 *   1. Local hour ≥ preferred hour — we never send before the user's chosen time.
 *   2. `periodIndex(now) - periodIndex(last_sent_at) ≥ frequency_days`.
 *      First-ever digests skip gate 2 and fire as soon as gate 1 opens.
 *
 * The period model means a late send (e.g. enabling at 23:00 with
 * `preferred_hour=13`) does NOT lock the schedule to that late hour: the next
 * eligible period begins at 13:00 the following day.
 */
export function shouldSendDigestNow(
	profile: DigestProfile,
	timezone: string | null,
	now: Date = new Date()
): boolean {
	const preferredHour = profile.email_digest_preferred_hour ?? DEFAULT_DIGEST_PREFERRED_HOUR;
	const frequencyDays = profile.email_digest_frequency_days ?? DEFAULT_DIGEST_FREQUENCY_DAYS;

	if (localParts(now, timezone).hour < preferredHour) return false;

	if (!profile.email_digest_last_sent_at) return true;

	const nowPeriod = periodIndex(now, preferredHour, timezone);
	const lastPeriod = periodIndex(profile.email_digest_last_sent_at, preferredHour, timezone);
	return nowPeriod - lastPeriod >= frequencyDays;
}

/**
 * Who a profile's digest goes to: the address of the account that owns it.
 *
 * Not the profile's own `email_address`, which is free text for a resume and
 * was never confirmed by anyone, and not a choice between the two any more
 * (`email_digest_send_to` is still a column; nothing reads it). A digest sent
 * on a schedule to an address the account merely typed is mail the instance
 * sends to a stranger. See the same note in the app's email-digest route.
 *
 * Empty when the account has no address, and the caller skips the profile.
 */
export function digestRecipients(userEmail: string | null | undefined): string[] {
	return userEmail ? [userEmail] : [];
}

/**
 * Compute the lower bound timestamp for "new matches" included in the
 * digest. For repeat sends: from the last digest. For first-ever sends:
 * `frequency_days` ago (so the user gets a "since you signed up" digest).
 */
export function digestSinceCutoff(
	profile: Pick<DigestProfile, 'email_digest_last_sent_at' | 'email_digest_frequency_days'>,
	now: Date = new Date()
): Date {
	if (profile.email_digest_last_sent_at) {
		return profile.email_digest_last_sent_at;
	}
	const frequencyDays = profile.email_digest_frequency_days ?? DEFAULT_DIGEST_FREQUENCY_DAYS;
	return new Date(now.getTime() - frequencyDays * 86400_000);
}
