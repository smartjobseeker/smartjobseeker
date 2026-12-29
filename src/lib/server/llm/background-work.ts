/**
 * Marks the model calls that run while the server matches postings, runs an
 * import or reads relayed mail.
 *
 * What the model reads there was written by others: whoever can put a posting on
 * a board or mail an address can make such a call fail, and a failed call counts
 * against the account's daily limit (failed-attempts.ts). So those have a share of
 * the limit of their own: once it is used up this work pauses, and the letters
 * and the assistant go on (SEC-091).
 *
 * The mark is ambient, because the calls sit many layers below the work that
 * makes them. A gate asked before the work starts passes `{ background: true }`
 * to `getBalance` itself.
 */
import { AsyncLocalStorage } from 'node:async_hooks';

const marked = new AsyncLocalStorage<true>();

/** Run `work` with the model calls it makes counted as background work. */
export function asBackgroundWork<T>(work: () => Promise<T>): Promise<T> {
	return marked.run(true, work);
}

/** Whether this runs inside `asBackgroundWork`. */
export function isBackgroundWork(): boolean {
	return marked.getStore() === true;
}
