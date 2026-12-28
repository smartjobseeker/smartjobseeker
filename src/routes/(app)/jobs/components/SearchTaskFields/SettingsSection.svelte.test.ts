import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createRawSnippet } from 'svelte';
import { fireEvent, render, screen } from '@testing-library/svelte';
import SettingsSection from './SettingsSection.svelte';

const props = {
	section: 'schedule',
	title: 'Schedule',
	summary: 'Only when you press Start',
	taskId: 7,
	uiPreferences: {},
	children: createRawSnippet(() => ({ render: () => '<input aria-label="Frequency" />' }))
};

const fetched = vi.fn(async (_url: string, _init: RequestInit) => Response.json({ ok: true }));
beforeEach(() => {
	fetched.mockClear();
	vi.stubGlobal('fetch', fetched);
});
afterEach(() => vi.unstubAllGlobals());

describe('SettingsSection', () => {
	it('starts folded, with what it is on, and remembers being opened', async () => {
		render(SettingsSection, { props });
		expect(screen.getByText('Only when you press Start')).toBeTruthy();
		expect(screen.queryByLabelText('Frequency')).toBeNull();

		await fireEvent.click(screen.getByRole('button'));
		expect(screen.getByRole('button').getAttribute('aria-expanded')).toBe('true');
		expect(screen.getByLabelText('Frequency')).toBeTruthy();
		expect(fetched.mock.calls[0][0]).toBe('/api/import-tasks/7/ui-preferences');
		expect(fetched.mock.calls[0][1].body).toBe('{"task_sections_schedule":true}');
	});

	it('opens the way the task was left', () => {
		render(SettingsSection, {
			props: { ...props, uiPreferences: { task_sections_schedule: true } }
		});
		expect(screen.getByLabelText('Frequency')).toBeTruthy();
	});

	it('keeps what was typed when it is folded and opened again', async () => {
		render(SettingsSection, { props });
		const row = screen.getByRole('button');
		await fireEvent.click(row);
		const input = screen.getByLabelText<HTMLInputElement>('Frequency');
		input.value = 'weekly';
		await fireEvent.click(row);
		await fireEvent.click(row);
		expect(screen.getByLabelText<HTMLInputElement>('Frequency').value).toBe('weekly');
	});
});
