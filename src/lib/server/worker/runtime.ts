/**
 * What every part of the background worker shares: the Redis connection its
 * BullMQ workers use, the recurring jobs, and whether the process is still
 * running or shutting down.
 *
 * The worker is assembled from parts (`matcher-loop.ts`, `feed-workers.ts`,
 * `run-recovery.ts`, `scheduler.ts`), each taking this runtime. `scripts/worker.ts`
 * puts the open ones together; a deployment with more queues of its own adds
 * them to the same runtime.
 */
import type { ConnectionOptions } from 'bullmq';
import { PeriodicJobs } from './periodic-jobs.ts';

export class WorkerRuntime {
	readonly connection: ConnectionOptions;
	/**
	 * Every recurring background job (matcher, scheduler, the recovery pollers,
	 * the retention sweeps) is registered here and torn down by one `stopAll()`
	 * at shutdown.
	 */
	readonly periodicJobs = new PeriodicJobs();
	private running = true;

	constructor(connection: ConnectionOptions = workerRedisConnection()) {
		this.connection = connection;
	}

	isRunning(): boolean {
		return this.running;
	}

	/** Marks the process as shutting down; loops stop at their next check. */
	stop(): void {
		this.running = false;
	}
}

/**
 * The worker's Redis connection.
 *
 * RESP2. ioredis 6 defaults to RESP3 and BullMQ takes ioredis as a peer
 * dependency, so the bump moves the queue's wire protocol unless pinned. See
 * `queue/connection.ts` for the full reasoning; verified with
 * `redis-cli CLIENT LIST | grep resp=`.
 */
export function workerRedisConnection(): ConnectionOptions {
	return {
		host: process.env.REDIS_HOST || 'localhost',
		port: parseInt(process.env.REDIS_PORT || '6379'),
		protocol: 2
	};
}

/** A BullMQ worker error that only means a job was removed or finished under it. */
export function isBenignWorkerError(error: Error): boolean {
	return (
		!!error.message?.includes('could not renew lock') ||
		!!error.message?.includes('is not in the active state')
	);
}
