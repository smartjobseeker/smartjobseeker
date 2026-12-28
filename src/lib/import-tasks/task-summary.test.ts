import { describe, expect, it } from 'vitest';
import {
	amountSummary,
	runProgress,
	runResult,
	scheduleSummary,
	searchSummary,
	signInSummary
} from './task-summary.ts';

const browser = { isFeed: false, usesPlace: true };
const stats = { total: 0, completed: 0, skipped: 0, error: 0, new: 0, existing: 0 };

describe('searchSummary', () => {
	it('names the address of a task that has its own', () => {
		const task = { search_url: 'https://acme.example/jobs?q=python' };
		expect(searchSummary(task, { isFeed: false, usesPlace: false })).toBe(
			'What is at its Jobs URL'
		);
		expect(searchSummary(task, { isFeed: true, usesPlace: true })).toBe(
			'Everything the site lists'
		);
	});

	it('names the keywords, the place and the filters that are set', () => {
		expect(
			searchSummary(
				{
					search_term: ' python ',
					search_location: 'Berlin',
					search_filters: {
						sort_by: 'relevance',
						work_location: ['any'],
						experience_level: ['senior', 'lead']
					}
				},
				browser
			)
		).toBe('python · Berlin · Senior or Lead');
	});

	it('leaves out a place the run does not use', () => {
		expect(searchSummary({ search_location: 'Berlin' }, { isFeed: false, usesPlace: false })).toBe(
			'Everything the site lists'
		);
	});

	it('says that a feed takes remote jobs from anywhere', () => {
		expect(
			searchSummary({ search_location: 'Germany, remote' }, { isFeed: true, usesPlace: true })
		).toBe('Germany · Remote from any country');
	});
});

it('says when the task runs', () => {
	expect(scheduleSummary({ schedule_interval_hours: null }, false)).toBe(
		'Only when you press Start'
	);
	expect(scheduleSummary({ schedule_interval_hours: 72, schedule_preferred_hour: 7 }, false)).toBe(
		'Every 3 days around 7:00 AM'
	);
});

it('says how much a run takes', () => {
	expect(amountSummary({ max_jobs: 25, skip_existing: true })).toBe(
		'Up to 25 jobs · skips jobs you have'
	);
	expect(amountSummary({ stop_after_duplicates: 5, skip_first: 10 })).toBe(
		'Up to 100 jobs · updates jobs you have · stops after 5 in a row · skips the first 10'
	);
});

it('says whether anybody has to sign in', () => {
	const job_platform = { login_page_url: 'https://jobs.example.com/login' };
	expect(signInSummary({ login_mode: 'none', job_platform })).toBe('Runs without signing in');
	expect(signInSummary({ login_mode: 'manual', job_platform })).toBe('You sign in, in the browser');
	expect(signInSummary({ login_mode: 'manual', job_platform: null })).toBe('Not needed');
});

describe('a run', () => {
	it('has nothing to say before it found a job', () => {
		expect(runResult(undefined)).toBeNull();
		expect(runResult(stats)).toBeNull();
		expect(runProgress(stats)).toBeNull();
	});

	it('says what it brought in', () => {
		expect(runResult({ ...stats, total: 25, new: 1, existing: 22, error: 2 })).toBe(
			'1 new job · 22 you already had · 2 failed'
		);
		expect(runResult({ ...stats, total: 4, existing: 4 })).toBe('No new jobs · 4 you already had');
	});

	it('counts the skipped and failed jobs as read', () => {
		expect(
			runProgress({ ...stats, total: 25, completed: 5, skipped: 1, error: 1, new: 3 })
		).toEqual({ done: 7, total: 25, text: '7 of 25 jobs read · 3 new' });
	});
});
