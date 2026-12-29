import { expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/svelte';
import type { ComponentProps } from 'svelte';
import ApplicationMenu from './ApplicationMenu.svelte';

const TODAY = '2026-10-01';

function open(fields: Record<string, unknown> = {}) {
	const app = {
		id: 1,
		status: 'applying',
		status_step: 'Preparing',
		interview_rounds: null,
		snoozed_until: null,
		application_sent_date: null,
		last_activity: new Date(TODAY),
		date_created: new Date(TODAY),
		job: { title: 'Developer' },
		...fields
	} as unknown as ComponentProps<typeof ApplicationMenu>['app'];
	const onDelete = vi.fn();
	render(ApplicationMenu, {
		props: { app, today: TODAY, open: true, onToggle: vi.fn(), onDelete, submit: () => {} }
	});
	return { onDelete };
}

const items = () =>
	screen
		.getAllByRole('button')
		.slice(1)
		.map((b) => b.textContent?.trim());

it('offers snoozing, discontinuing and deleting an open one', () => {
	open();
	expect(items()).toEqual(['Snooze', 'Discontinue', 'Delete…']);
});

it('offers only deleting once it has an ending', () => {
	open({ status: 'rejected', status_step: null });
	expect(items()).toEqual(['Delete…']);
});

it('offers to bring a snoozed one back', () => {
	open({ snoozed_until: '2026-10-08' });
	expect(items()).toEqual(['Resume now', 'Snooze again', 'Discontinue', 'Delete…']);
});

it('offers to record a follow-up when one is due', () => {
	open({ status_step: 'Applied', last_activity: new Date('2026-09-05') });
	expect(items()[0]).toBe('Mark followed up');
});

it('shows how long to snooze for only when asked', async () => {
	open();
	expect(screen.queryByText('1 week')).toBeNull();
	await fireEvent.click(screen.getByRole('button', { name: 'Snooze' }));
	expect(screen.queryByText('1 week')).not.toBeNull();
});

it('leaves asking before a delete to the page', async () => {
	const { onDelete } = open();
	await fireEvent.click(screen.getByRole('button', { name: 'Delete…' }));
	expect(onDelete).toHaveBeenCalledOnce();
});
