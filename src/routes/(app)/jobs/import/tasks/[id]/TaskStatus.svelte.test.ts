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
});
