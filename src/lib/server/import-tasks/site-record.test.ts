/**
 * What a site's recent runs are rounded to. The answer is about the site, so a
 * device that was off or a server restart must not count against it.
 */
import { describe, expect, it, vi } from 'vitest';

vi.mock('#lib/server/db/index.ts', () => ({ dbDirect: {} }));

import { type RunTally, verdictFor } from './site-record.ts';

const runs = (n: number, status: string, over: Partial<RunTally> = {}): RunTally => ({
	status,
	failureKind: null,
	foundJobs: status !== 'error',
	runs: n,
	...over
});

describe('verdictFor', () => {
	it('rounds the share of runs that worked', () => {
		expect(verdictFor([runs(9, 'success'), runs(1, 'error')]).verdict).toBe('works');
		expect(verdictFor([runs(5, 'success'), runs(5, 'error')]).verdict).toBe('unreliable');
		expect(verdictFor([runs(1, 'success'), runs(20, 'error')]).verdict).toBe('not_working');
	});

	it('says nothing about a site with next to no runs', () => {
		expect(verdictFor([]).verdict).toBe('no_recent_runs');
		expect(verdictFor([runs(2, 'error')]).verdict).toBe('no_recent_runs');
	});

	it('counts a partial run that found jobs as one that worked, and leaves out one that did not', () => {
		expect(verdictFor([runs(4, 'partial')]).verdict).toBe('works');
		expect(verdictFor([runs(4, 'partial', { foundJobs: false })]).verdict).toBe('no_recent_runs');
	});

	it('counts a run that could not read most jobs as failed, whatever it found', () => {
		const unread = { failureKind: 'jobs_unreadable' };
		expect(verdictFor([runs(4, 'partial', unread)]).verdict).toBe('not_working');
		expect(verdictFor([runs(4, 'partial', { ...unread, foundJobs: false })]).verdict).toBe(
			'not_working'
		);
	});

	it('leaves out what was not the site’s doing', () => {
		for (const failureKind of ['device_unavailable', 'browser_disconnected', 'infrastructure']) {
			const record = verdictFor([runs(4, 'success'), runs(30, 'error', { failureKind })]);
			expect(record.verdict, failureKind).toBe('works');
		}
		expect(verdictFor([runs(4, 'success'), runs(30, 'cancelled')]).verdict).toBe('works');
	});

	it('says when it is the sign-in that stops them', () => {
		const failing = [runs(1, 'success'), runs(9, 'error', { failureKind: 'auth_password' })];
		expect(verdictFor(failing)).toEqual({ verdict: 'not_working', stopsAtSignIn: true });
		expect(verdictFor([...failing, runs(12, 'error')]).stopsAtSignIn).toBe(false);
	});
});
