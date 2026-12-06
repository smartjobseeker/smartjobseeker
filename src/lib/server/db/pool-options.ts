/**
 * What both pools are built with, beside their connection string.
 *
 * pg's defaults are ten connections and no limit on the wait for one. The
 * second is the one that hurts: when every connection is held (a slow query,
 * or a caller waiting on a payment provider inside a transaction), the next
 * query queues without end, and so does everything behind it. A request then
 * hangs until its client gives up, a worker cycle never returns, and nothing
 * is logged, because nothing failed.
 *
 * With `connectionTimeoutMillis` the wait ends in an error ("timeout exceeded
 * when trying to connect") that names the problem: a request answers 500, a
 * periodic job logs a failed cycle and runs again at its next tick, and a
 * queue job fails into its own retry. pg uses the one option for both waits,
 * for a free connection and for a new one to open.
 *
 * Thirty seconds is longer than the longest hold we know of on purpose (a
 * payment provider call gives up after 15 seconds and is tried twice), so a
 * wait that would have ended does not become an error.
 */

export const DEFAULT_POOL_MAX = 10;
export const DEFAULT_POOL_ACQUIRE_TIMEOUT_MS = 30_000;

export interface PoolOptions {
	max: number;
	connectionTimeoutMillis: number;
}

function positiveInt(raw: string | undefined, fallback: number, allowZero = false): number {
	if (raw === undefined || raw.trim() === '') return fallback;
	const n = Number(raw);
	if (!Number.isInteger(n) || n < 0 || (n === 0 && !allowZero)) return fallback;
	return n;
}

/**
 * `SJS_DB_POOL_MAX` sizes each pool. `SJS_DB_POOL_ACQUIRE_TIMEOUT_MS` is the
 * wait, where 0 brings back pg's wait without end. A value that is not a whole
 * number falls back to the default rather than reaching pg as NaN.
 */
export function poolOptions(env: Record<string, string | undefined> = process.env): PoolOptions {
	return {
		max: positiveInt(env.SJS_DB_POOL_MAX, DEFAULT_POOL_MAX),
		connectionTimeoutMillis: positiveInt(
			env.SJS_DB_POOL_ACQUIRE_TIMEOUT_MS,
			DEFAULT_POOL_ACQUIRE_TIMEOUT_MS,
			true
		)
	};
}

/**
 * An idle connection the server closed (a database restart, a failover) is
 * reported as an 'error' event on the pool. With no listener Node treats it as
 * an uncaught exception and the process exits. The pool has already dropped
 * the connection, so logging is all there is to do.
 */
export function logIdleClientError(label: string): (err: Error) => void {
	return (err) => {
		console.error(`[db] Idle ${label} connection dropped: ${err.message}`);
	};
}
