import { describe, expect, it } from 'vitest';
import {
	getSearchTaskStatusIcon,
	attentionFilter,
	searchTaskAttention,
	summarizeSearchTasks
} from '#lib/search-task-status.ts';

const task = (status: string | null, is_active = true) => ({
	status,
	is_active,
	status_message: null as string | null,
	auto_disabled_at: null as Date | null,
	user_paused_at: null as Date | null
});

describe('summarizeSearchTasks', () => {
	it('counts what went wrong on the tasks that are on', () => {
		expect(
			summarizeSearchTasks([
				task('success'),
				task('error'),
				task('partial'),
				task(null),
				task('error', false),
				task('partial', false)
			])
		).toEqual({ total: 6, active: 4, failing: 1, blocked: 0, partial: 1 });
	});

	it('counts a run waiting for the user even when its task is switched off', () => {
		expect(summarizeSearchTasks([task('blocked', false)])).toMatchObject({ active: 0, blocked: 1 });
	});
});

describe('searchTaskAttention', () => {
	const switchedOff = { ...task('error', false), auto_disabled_at: new Date() };

	it('waits for the user on a task the app switched off', () => {
		expect(searchTaskAttention(switchedOff)).toBe('blocked');
	});

	it('leaves alone a task the user paused', () => {
		expect(searchTaskAttention({ ...switchedOff, user_paused_at: new Date() })).toBeNull();
		expect(searchTaskAttention(task('error', false))).toBeNull();
	});

	it('has no warning for a run that found nothing new', () => {
		const nothing = { ...task('partial'), status_message: 'No new jobs found' };
		expect(searchTaskAttention(nothing)).toBeNull();
		expect(getSearchTaskStatusIcon({ ...nothing, last_run: null }).colorClass).toContain('success');
		expect(
			searchTaskAttention({ ...nothing, status_message: 'Searched without your location' })
		).toBe('partial');
	});

	it('says nothing while a switched-off task is being run by hand', () => {
		expect(searchTaskAttention({ ...switchedOff, status: 'running' })).toBeNull();
	});
});

describe('attentionFilter', () => {
	const summary = summarizeSearchTasks([task('error'), task('success')]);

	it('takes a kind that has tasks', () => {
		expect(attentionFilter('failing', summary)).toBe('failing');
	});

	it('shows everything for an unknown kind, or one with no tasks left', () => {
		expect(attentionFilter(null, summary)).toBeNull();
		expect(attentionFilter('total', summary)).toBeNull();
		expect(attentionFilter('partial', summary)).toBeNull();
	});
});
