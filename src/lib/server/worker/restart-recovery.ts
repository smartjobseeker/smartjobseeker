/**
 * What becomes of a run whose worker went away: at the next worker's startup,
 * and when BullMQ gives up on its job. Pure, so the rules are testable
 * without Redis.
 */

export type RestartVerdict = 'resume' | 'cancel';

/** States in which BullMQ will still run the job: now, or once it is picked up. */
const WILL_RUN_STATES = new Set([
	'active',
	'waiting',
	'delayed',
	'prioritized',
	'waiting-children'
]);

/**
 * A restart used to mark every unfinished run cancelled while its job stayed
 * in Redis. BullMQ then ran the job anyway (a waiting one in its turn, an
 * active one as stalled), so the run read "cancelled, worker restarted" and
 * came back to life a moment later. The job decides now:
 *
 * - the job will still run: the run goes back to `queued` and resumes, which
 *   is what happened all along; only the status told otherwise;
 * - the user had asked it to stop: a restart is not a reason to start it
 *   again, so it is cancelled and its job removed;
 * - the job is gone or finished: nothing will run it. Cancel.
 */
export function restartVerdict(input: { status: string; jobState: string }): RestartVerdict {
	if (input.status === 'stopping') return 'cancel';
	return WILL_RUN_STATES.has(input.jobState) ? 'resume' : 'cancel';
}

/**
 * How often an import's job may come back after its worker was killed outright
 * (`maxStalledCount`). BullMQ's own default is once, so a second crash or
 * reboot ended an import that would have finished. It stays bounded because
 * the import may be what takes the worker down.
 */
export const MAX_STALLS = 3;

/** What a run says that was started again as often as is allowed. */
export const INTERRUPTED_TOO_OFTEN = 'Interrupted by server restarts too many times';

/**
 * Whether BullMQ failed the job because its worker kept dying under it. The
 * message is all it gives: the error is made from the text its script stored.
 */
export function stalledTooOften(error: Error): boolean {
	return error.message.startsWith('job stalled more than');
}
