/**
 * Jobs whose scoring failed and was paid for all the same.
 *
 * The matcher's own count of a job's failures (matcher-decisions.ts) is in
 * memory and forgotten within the hour, so that an outage bans nothing. But an
 * answer that was cut off or did not fit its schema is billed, and counts against
 * the account's daily limit for failed calls (llm/failed-attempts.ts): a posting
 * that can never be scored would use that up every day. So those failures are
 * kept in Redis as well, for a day, where a restart does not forget them, and
 * the match queue counts and asks here too (job/match-trigger.ts).
 *
 * Without Redis this answers nothing, and the count in memory is what is left.
 */
import { failedAttemptsOf } from '#lib/server/llm/failed-attempts.ts';
import { failOpen } from '#lib/server/queue/redis-fail-open.ts';
import { MAX_JOB_ATTEMPTS } from './matcher-decisions';

const DAY_SECONDS = 24 * 60 * 60;

/** One hash per profile and day: job id to paid failures. */
const keyOf = (profileId: number, day: number) => `matcher:unscorable:${profileId}:${day}`;
const today = () => Math.floor(Date.now() / 1000 / DAY_SECONDS);

/** Whether the provider billed an attempt of the call this error ended. */
export function wasBilled(error: unknown): boolean {
	let at = error;
	for (let depth = 0; at && depth < 5; depth++) {
		if (failedAttemptsOf(at).length > 0) return true;
		at = (at as { cause?: unknown }).cause;
	}
	return false;
}

/** Count a paid failure of this job. */
export async function noteUnscorable(profileId: number, jobId: number): Promise<void> {
	const key = keyOf(profileId, today());
	await failOpen('[Matcher] noting a failed job', 'it is counted in memory only', (redis) =>
		redis.multi().hincrby(key, String(jobId), 1).expire(key, DAY_SECONDS).exec()
	);
}

/** The jobs of this profile that had their tries today. */
export async function unscorableJobIds(profileId: number): Promise<number[]> {
	const counts = await failOpen('[Matcher] reading the failed jobs', 'going on without', (redis) =>
		redis.hgetall(keyOf(profileId, today()))
	);
	return Object.entries(counts ?? {})
		.filter(([, failures]) => Number(failures) >= MAX_JOB_ATTEMPTS)
		.map(([jobId]) => Number(jobId));
}
