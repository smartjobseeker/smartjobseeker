/**
 * What the stale-queued check does with one run that has sat `queued` past
 * the timeout. Pure, so the rule is testable without Redis.
 */

export type QueuedRunVerdict = 'leave' | 'watch' | 'cancel';

/**
 * A run whose device is taken is picked up and put back every 15 seconds
 * (cloud `worker.ts`), so one the worker looked at this recently is not stuck.
 */
const PICKED_UP_RECENTLY_MS = 2 * 60_000;

const PENDING_STATES = new Set(['waiting', 'delayed', 'prioritized', 'waiting-children']);

/**
 * - `active`: the worker has it and the row lags. Leave it.
 * - gone from Redis, or finished: nothing will ever run it. Cancel.
 * - pending behind an active job: backlog. Leave it.
 * - pending, and the worker looked at it moments ago: its device is taken, and
 *   not always by a run. Somebody may have the browser open by hand, for as
 *   long as they use it, with nothing active on the queue. Leave it.
 * - pending with nothing active: stuck only if that holds on two checks in a
 *   row. One look cannot tell a dead queue from the gap between two jobs, and
 *   a run waiting on its device sits `delayed` for up to 15 s after the run
 *   ahead of it finishes with nothing active at all. A single look there
 *   cancelled the whole backlog of a device that was working through it.
 */
export function queuedRunVerdict(input: {
	state: string;
	queueActive: number;
	/** Since a worker last had the job in hand, or null when none ever did. */
	pickedUpAgoMs: number | null;
	seenIdleBefore: boolean;
}): QueuedRunVerdict {
	if (input.state === 'active') return 'leave';
	if (!PENDING_STATES.has(input.state)) return 'cancel';
	if (input.queueActive > 0) return 'leave';
	if (input.pickedUpAgoMs !== null && input.pickedUpAgoMs < PICKED_UP_RECENTLY_MS) return 'leave';
	return input.seenIdleBefore ? 'cancel' : 'watch';
}
