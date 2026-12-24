import { describe, expect, it } from 'vitest';
import { summarizeSearchTasks } from '#lib/search-task-status.ts';

const task = (status: string | null, is_active = true) => ({ status, is_active });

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
