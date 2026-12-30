import { describe, expect, it } from 'vitest';
import { render, screen } from '@testing-library/svelte';
import TaskStatus from './TaskStatus.svelte';

const props = {
	searchTask: {
		status: 'error',
		status_message: 'Platform login failed',
		job_platform: { name: 'Acme Jobs' }
	},
	canStart: true,
	time: {},
	intervention: {},
	showForceStop: false,
	forceStop: () => {}
} as never;

describe('TaskStatus', () => {
	it('does not show how the run before ended while a new one starts', async () => {
		const { rerender } = render(TaskStatus, { props });
		expect(screen.getByText('Platform login failed')).toBeTruthy();

		await rerender({ isStarting: true });
		expect(screen.queryByText('Platform login failed')).toBeNull();
		expect(screen.getByText('Starting...')).toBeTruthy();
	});

	it('gives a failed run its own time, not that of the last one that worked', async () => {
		const ago = (hours: number) => new Date(Date.now() - hours * 3_600_000).toISOString();
		const task = { status: 'error', status_message: 'Platform login failed', last_run: ago(72) };
		const { rerender } = render(TaskStatus, {
			props: { ...(props as object), searchTask: task } as never
		});
		expect(screen.queryByText(/ago/)).toBeNull();

		await rerender({ run: { started_at: ago(3), finished_at: ago(2) } } as never);
		expect(screen.getByText('2h ago')).toBeTruthy();
	});

	it('says of a queued one that it starts, and does not say it runs', () => {
		const task = { status: 'queued', status_message: null, job_platform: { name: 'Acme Jobs' } };
		render(TaskStatus, { props: { ...(props as object), searchTask: task } as never });
		expect(screen.getByText(/Starts automatically/)).toBeTruthy();
		expect(screen.queryByText(/running/i)).toBeNull();
	});
});
