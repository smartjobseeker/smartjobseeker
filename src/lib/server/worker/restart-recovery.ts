/**
 * What worker startup does with one run the previous worker left unfinished.
 * Pure, so the rule is testable without Redis.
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
