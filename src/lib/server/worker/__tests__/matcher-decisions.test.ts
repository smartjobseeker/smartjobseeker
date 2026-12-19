import { describe, expect, it } from 'vitest';
import {
	benchedJobIds,
	clearJobFailure,
	countBenchedJobs,
	createBackoff,
	isCollectedDataStale,
	isProfileCoolingDown,
	JOB_FAILURE_MEMORY_MS,
	MAX_JOB_ATTEMPTS,
	MAX_REMEMBERED_JOBS,
	PROVIDER_COOLDOWN_MS,
	pushBoundedError,
	recordJobFailure,
	recordProviderOutage
} from '../matcher-decisions.js';

describe('isCollectedDataStale', () => {
	const earlier = new Date('2026-01-10T00:00:00Z');
	const later = new Date('2026-01-15T00:00:00Z');

	it('returns true when no collected_data row exists yet (first run)', () => {
		expect(isCollectedDataStale({ profileDateUpdated: later, collected: null })).toBe(true);
	});

	it("returns true when collected is undefined (Drizzle's findFirst can return undefined)", () => {
		expect(isCollectedDataStale({ profileDateUpdated: later, collected: undefined })).toBe(true);
	});

	it('returns false when profile was never updated (nothing to re-export)', () => {
		expect(
			isCollectedDataStale({
				profileDateUpdated: null,
				collected: { date_updated: earlier }
			})
		).toBe(false);
	});

	it('returns true when collected has no date_updated (legacy/incomplete row)', () => {
		expect(
			isCollectedDataStale({
				profileDateUpdated: later,
				collected: { date_updated: null }
			})
		).toBe(true);
	});

	it('returns true when profile was updated after the last collection', () => {
		expect(
			isCollectedDataStale({
				profileDateUpdated: later,
				collected: { date_updated: earlier }
			})
		).toBe(true);
	});

	it('returns false when collected_data is fresher than the profile', () => {
		// Profile updated, but the collection happened later — no re-export needed.
		expect(
			isCollectedDataStale({
				profileDateUpdated: earlier,
				collected: { date_updated: later }
			})
		).toBe(false);
	});

	it('treats equal timestamps as up-to-date (no re-export)', () => {
		// The check uses strict > so equal timestamps don't trigger a re-export.
		expect(
			isCollectedDataStale({
				profileDateUpdated: earlier,
				collected: { date_updated: earlier }
			})
		).toBe(false);
	});
});

describe('pushBoundedError', () => {
	it('appends when below the cap', () => {
		const errors = [{ msg: 'a' }, { msg: 'b' }];
		const result = pushBoundedError(errors, { msg: 'c' }, 5);
		expect(result).toEqual([{ msg: 'a' }, { msg: 'b' }, { msg: 'c' }]);
		// Mutates in place
		expect(result).toBe(errors);
	});

	it('evicts the oldest entry when the cap is exceeded', () => {
		const errors = [{ msg: 'a' }, { msg: 'b' }, { msg: 'c' }];
		pushBoundedError(errors, { msg: 'd' }, 3);
		expect(errors).toEqual([{ msg: 'b' }, { msg: 'c' }, { msg: 'd' }]);
	});

	it('evicts only one entry per push (FIFO, not bulk reset)', () => {
		// Verify the implementation isn't truncating to cap each time — that would
		// drop too many entries if the array somehow grew past cap+1.
		const errors = [{ id: 1 }, { id: 2 }, { id: 3 }, { id: 4 }];
		pushBoundedError(errors, { id: 5 }, 3);
		// Pushed 5, evicted only the head (id:1) — left with 4 entries since
		// the buffer was already over-cap. Will normalize on subsequent pushes.
		expect(errors).toEqual([{ id: 2 }, { id: 3 }, { id: 4 }, { id: 5 }]);
	});

	it('works with cap=0 (no errors retained)', () => {
		const errors: { msg: string }[] = [];
		pushBoundedError(errors, { msg: 'a' }, 0);
		expect(errors).toEqual([]);
	});

	it('works with cap=1 (always exactly the latest error)', () => {
		const errors: { msg: string }[] = [];
		pushBoundedError(errors, { msg: 'a' }, 1);
		pushBoundedError(errors, { msg: 'b' }, 1);
		pushBoundedError(errors, { msg: 'c' }, 1);
		expect(errors).toEqual([{ msg: 'c' }]);
	});
});

describe('matcher failure back-off', () => {
	const T0 = 1_700_000_000_000;

	it('keeps offering a job until it has failed enough times', () => {
		const backoff = createBackoff();
		expect(recordJobFailure(backoff, 7, T0)).toBe(false);
		expect(recordJobFailure(backoff, 7, T0 + 1000)).toBe(false);
		expect(recordJobFailure(backoff, 7, T0 + 2000)).toBe(true);
		expect(benchedJobIds(backoff, T0 + 3000)).toEqual([7]);
	});

	it('forgets a job that scores', () => {
		const backoff = createBackoff();
		recordJobFailure(backoff, 7, T0);
		recordJobFailure(backoff, 7, T0);
		clearJobFailure(backoff, 7);
		// Back to one, not three: the count is about a job that keeps failing,
		// not a job that failed twice last week.
		expect(recordJobFailure(backoff, 7, T0)).toBe(false);
	});

	it('forgets an old failure rather than accumulating it into a ban', () => {
		const backoff = createBackoff();
		recordJobFailure(backoff, 7, T0);
		recordJobFailure(backoff, 7, T0);
		const later = T0 + JOB_FAILURE_MEMORY_MS + 1;
		expect(recordJobFailure(backoff, 7, later)).toBe(false);
	});

	it('unbenches a job once its record expires', () => {
		const backoff = createBackoff();
		for (let i = 0; i < MAX_JOB_ATTEMPTS; i++) recordJobFailure(backoff, 7, T0);
		expect(benchedJobIds(backoff, T0 + 1)).toEqual([7]);
		expect(benchedJobIds(backoff, T0 + JOB_FAILURE_MEMORY_MS + 1)).toEqual([]);
		expect(backoff.jobs.size).toBe(0);
	});

	it('bounds what it remembers', () => {
		const backoff = createBackoff();
		for (let id = 0; id < MAX_REMEMBERED_JOBS + 50; id++) {
			recordJobFailure(backoff, id, T0);
		}
		expect(backoff.jobs.size).toBe(MAX_REMEMBERED_JOBS);
		// The oldest go first, so the most recent failures are the ones kept.
		expect(backoff.jobs.has(MAX_REMEMBERED_JOBS + 49)).toBe(true);
		expect(backoff.jobs.has(0)).toBe(false);
	});

	it('benches the profile, not the jobs, when the provider is down', () => {
		const backoff = createBackoff();
		recordProviderOutage(backoff, T0, 'Quota/balance exceeded for groq');
		expect(isProfileCoolingDown(backoff, T0 + 1000)).toBe(true);
		expect(isProfileCoolingDown(backoff, T0 + PROVIDER_COOLDOWN_MS)).toBe(false);
		// Crucially: no job was blamed. Ten good jobs must not sit out an hour
		// because the key was briefly wrong.
		expect(benchedJobIds(backoff, T0 + 1000)).toEqual([]);
		// The reason is kept so the dashboard can say why, rather than showing a
		// profile that appears to have stopped for no reason.
		expect(backoff.cooldownReason).toContain('Quota');
	});

	it('counts benched jobs without expiring them', () => {
		const backoff = createBackoff();
		for (let i = 0; i < MAX_JOB_ATTEMPTS; i++) recordJobFailure(backoff, 7, T0);
		recordJobFailure(backoff, 8, T0);
		expect(countBenchedJobs(backoff, T0 + 1)).toBe(1);
		// Read on the display path, so it must not prune: the number shown would
		// otherwise depend on how often someone looked at it.
		expect(countBenchedJobs(backoff, T0 + JOB_FAILURE_MEMORY_MS + 1)).toBe(0);
		expect(backoff.jobs.size).toBe(2);
	});

	it('starts clean', () => {
		const backoff = createBackoff();
		expect(isProfileCoolingDown(backoff, T0)).toBe(false);
		expect(benchedJobIds(backoff, T0)).toEqual([]);
	});
});
