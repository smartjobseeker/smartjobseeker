/**
 * The digest of new matches.
 */
import { dbDirect as db, eq, inArray } from '#lib/server/db/index.ts';
import { profiles, users } from '#lib/server/db/schema.ts';
import { dailyJobsPauseAt } from '#lib/server/job/daily-jobs.ts';
import { readMatchPreferences } from '#lib/server/job/match-preferences.ts';
import { sendDigestEmail } from '#lib/server/email/digest.ts';
import { loadDigestMatches } from '#lib/server/email/digest-matches.ts';
import {
	digestRecipients,
	digestSinceCutoff,
	digestTimezone,
	shouldSendDigestNow
} from './email-digest-decisions.ts';
import type { ReportFailure } from './periodic-jobs.ts';
import type { WorkerRuntime } from './runtime.ts';

// Email digest configuration (check every 15 minutes)
const EMAIL_DIGEST_INTERVAL_SECONDS = parseInt(
	process.env.SJS_EMAIL_DIGEST_INTERVAL_SECONDS || '900',
	10
);

const EMAIL_DIGEST_MAX_JOBS = 20;

// ============================================================================
// Email Digest Loop
// ============================================================================

async function runEmailDigestCycle(rt: WorkerRuntime, failed: ReportFailure): Promise<void> {
	try {
		// Find all profiles with email digest enabled
		const dueProfiles = await db.query.profiles.findMany({
			where: eq(profiles.email_digest_enabled, true),
			columns: {
				id: true,
				name: true,
				user_id: true,
				email_digest_frequency_days: true,
				email_digest_min_score: true,
				email_digest_last_sent_at: true,
				email_digest_preferred_hour: true,
				location_timezone: true,
				browser_timezone: true
			}
		});

		if (dueProfiles.length === 0) return;

		// Batch-load user timezones and emails for all relevant users
		const userIds = [...new Set(dueProfiles.map((p) => p.user_id).filter(Boolean))] as string[];
		const userRecords =
			userIds.length > 0
				? await db.query.users.findMany({
						where: inArray(users.id, userIds),
						columns: { id: true, timezone: true, email: true }
					})
				: [];
		const userMap = new Map(userRecords.map((u) => [u.id, u]));

		const appUrl = process.env.SJS_APP_URL_HOST || 'http://localhost:5173';

		for (const profile of dueProfiles) {
			if (!rt.isRunning()) break;

			const minScore = profile.email_digest_min_score ?? 70;
			const userRecord = profile.user_id ? userMap.get(profile.user_id) : null;
			const timezone = digestTimezone(profile, userRecord?.timezone);

			if (!shouldSendDigestNow(profile, timezone)) continue;

			const recipients = digestRecipients(userRecord?.email);
			if (recipients.length === 0) continue;

			const since = digestSinceCutoff(profile);

			try {
				// New matches above the minimum score since the last digest, less any
				// paying below the ask when Job Preferences say so (counted, not dropped
				// silently: the email says how many it left out).
				const { jobs: digestJobs, belowAsk } = await loadDigestMatches(profile.id, {
					minScore,
					since,
					limit: EMAIL_DIGEST_MAX_JOBS
				});

				if (digestJobs.length === 0) {
					// No new matches — still update last_sent_at so we don't re-check old matches
					await db
						.update(profiles)
						.set({ email_digest_last_sent_at: new Date() })
						.where(eq(profiles.id, profile.id));
					continue;
				}

				const { corpus_picks_enabled } = await readMatchPreferences(profile.id);
				const pauseAt =
					profile.user_id && corpus_picks_enabled ? await dailyJobsPauseAt(profile.user_id) : null;

				// Send to all recipients
				for (const to of recipients) {
					await sendDigestEmail({
						to,
						profileName: profile.name ?? 'Your profile',
						jobs: digestJobs,
						minScore,
						appUrl,
						belowAsk,
						dailyJobsPauseAt: pauseAt
					});
				}

				// Update last_sent_at
				await db
					.update(profiles)
					.set({ email_digest_last_sent_at: new Date() })
					.where(eq(profiles.id, profile.id));

				console.log(
					`📧 [Email Digest] Sent ${digestJobs.length} job(s) to ${recipients.length} address(es) (profile ${profile.id})`
				);
			} catch (err) {
				failed(err);
				console.error(
					`❌ [Email Digest] Failed for profile ${profile.id}:`,
					err instanceof Error ? err.message : String(err)
				);
			}
		}
	} catch (error) {
		failed(error);
		console.error(
			'❌ [Email Digest] Cycle error:',
			error instanceof Error ? error.message : String(error)
		);
	}
}

export async function startEmailDigest(rt: WorkerRuntime): Promise<void> {
	console.log(`📧 [Email Digest] Starting (poll: ${EMAIL_DIGEST_INTERVAL_SECONDS}s)`);

	await rt.periodicJobs.start({
		name: 'Email digest',
		intervalMs: EMAIL_DIGEST_INTERVAL_SECONDS * 1000,
		runAtStart: true,
		run: (failed) => runEmailDigestCycle(rt, failed)
	});
}
