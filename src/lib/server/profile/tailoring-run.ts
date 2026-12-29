/**
 * Whether a job's document is being tailored right now, and how it ended.
 *
 * A run lasts up to a minute and lives in the request that started it. A page
 * reloaded meanwhile has lost that request, while the run goes on: without this
 * it showed nothing, and the button started a second one.
 *
 * Kept in Redis, failing open: when it cannot be asked, a run goes ahead
 * unmarked, as it did before this existed.
 */
import { failOpen } from '#lib/server/queue/redis-fail-open.ts';
import type { TailoringOutcome } from '#lib/tailoring/run.ts';
import type { DocType } from '#lib/utils/profile-doc-url.ts';

const PREFIX = 'sjs:tailoring:';

/** Renewed while the run lasts, so one that died with its process is soon forgotten. */
const MARK_TTL_MS = 45_000;
const RENEW_MS = 15_000;
/** Long enough for a page that is watching to ask once more. */
const OUTCOME_TTL_MS = 5 * 60_000;

const markKey = (profileId: number, applicationId: number) =>
	`${PREFIX}${profileId}:${applicationId}`;
const outcomeKey = (profileId: number, applicationId: number) =>
	`${markKey(profileId, applicationId)}:outcome`;

const WHAT = '[Tailoring run] Redis';
const FALLBACK = 'going on without it';

export interface TailoringRunMark {
	/** Say how it ended. Call once everything the page shows is written. */
	finish(outcome: TailoringOutcome): Promise<void>;
}

/** Mark a run as under way, or null when this application already has one. */
export async function startTailoringRun(
	profileId: number,
	applicationId: number,
	docType: DocType
): Promise<TailoringRunMark | null> {
	const mark = markKey(profileId, applicationId);
	const outcome = outcomeKey(profileId, applicationId);

	const claimed = await failOpen(WHAT, FALLBACK, async (redis) =>
		(await redis.set(mark, docType, 'PX', MARK_TTL_MS, 'NX')) === 'OK' ? 'ours' : 'taken'
	);
	if (claimed === 'taken') return null;
	await failOpen(WHAT, FALLBACK, (redis) => redis.del(outcome));

	const renew = setInterval(() => {
		void failOpen(WHAT, FALLBACK, (redis) => redis.pexpire(mark, MARK_TTL_MS));
	}, RENEW_MS);
	renew.unref?.();

	return {
		async finish(result) {
			clearInterval(renew);
			// The outcome first: whoever sees the mark gone looks for it.
			await failOpen(WHAT, FALLBACK, (redis) =>
				redis.set(outcome, JSON.stringify(result), 'PX', OUTCOME_TTL_MS)
			);
			await failOpen(WHAT, FALLBACK, (redis) => redis.del(mark));
		}
	};
}

export interface TailoringRunState {
	/** The document type being tailored, or null when nothing is. */
	running: DocType | null;
	/** How the last run ended, for a few minutes after it did. */
	outcome: TailoringOutcome | null;
}

export async function tailoringRunState(
	profileId: number,
	applicationId: number
): Promise<TailoringRunState> {
	const mark = await failOpen(WHAT, FALLBACK, (redis) =>
		redis.get(markKey(profileId, applicationId))
	);
	if (mark) return { running: mark === 'cv' ? 'cv' : 'resume', outcome: null };
	const stored = await failOpen(WHAT, FALLBACK, (redis) =>
		redis.get(outcomeKey(profileId, applicationId))
	);
	return { running: null, outcome: stored ? (JSON.parse(stored) as TailoringOutcome) : null };
}
