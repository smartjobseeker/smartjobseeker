import { expect, it } from 'vitest';
import { render, screen } from '@testing-library/svelte';
import RunDetails from './RunDetails.svelte';

const props = (runItems: object) =>
	({
		run: { id: 5, status: 'running' },
		runs: { runItems, loadingItems: { 5: true }, runTabView: {}, runLogs: {}, logAutoScroll: {} },
		taskId: 1,
		profileSkillLevels: {},
		time: {},
		standalone: true
	}) as never;

it('says that the jobs load the first time only, and not each time they are asked for again', async () => {
	const { rerender } = render(RunDetails, { props: props({}) });
	expect(screen.getByText('Loading jobs...')).toBeTruthy();
	await rerender(props({ 5: { items: [] } }));
	expect(screen.queryByText('Loading jobs...')).toBeNull();
	expect(screen.getByText('No jobs discovered yet')).toBeTruthy();
});
