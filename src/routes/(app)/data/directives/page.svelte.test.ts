import { afterEach, describe, expect, test, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/svelte';

vi.mock('$app/forms', () => ({ enhance: () => ({ destroy() {} }) }));

import Page from './+page.svelte';

type Props = Parameters<typeof render<typeof Page>>[1];

const topic = (name: string, label: string, statement?: string) => ({
	topic: name,
	label,
	what: `What ${label} is about.`,
	usedBy: [{ key: 'chat', label: 'Assistant chat' }],
	live: statement ? { statement, statedAt: new Date('2026-12-01'), source: 'written here' } : null
});

function show(topics: ReturnType<typeof topic>[]) {
	render(Page, { data: { maxChars: 500, topics, history: [] }, form: null } as unknown as Props);
}

const field = () => screen.queryByRole<HTMLTextAreaElement>('textbox');

afterEach(cleanup);

describe('AI Instructions', () => {
	test('an example opens the editor with it filled in, and the next one goes after it', async () => {
		show([topic('writing_style', 'Writing style')]);
		expect(field()).toBeNull();

		await fireEvent.click(screen.getByRole('button', { name: 'No em dashes.' }));
		expect(field()!.value).toBe('No em dashes.');
		// Used, so it is no longer offered.
		expect(screen.queryByRole('button', { name: 'No em dashes.' })).toBeNull();

		await fireEvent.click(screen.getByRole('button', { name: 'Use British spelling.' }));
		expect(field()!.value).toBe('No em dashes. Use British spelling.');
	});

	test('Change opens the saved text, and Cancel leaves it as it was', async () => {
		show([topic('writing_style', 'Writing style', 'Keep it short.')]);
		await fireEvent.click(screen.getByRole('button', { name: 'Change' }));
		expect(field()!.value).toBe('Keep it short.');

		await fireEvent.input(field()!, { target: { value: 'Something else.' } });
		await fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
		expect(field()).toBeNull();
		expect(screen.getByText('Keep it short.')).toBeTruthy();
	});

	test('one editor at a time, and an empty one cannot be saved', async () => {
		show([topic('writing_style', 'Writing style'), topic('positioning', 'Positioning')]);
		await fireEvent.click(screen.getByRole('button', { name: 'No em dashes.' }));
		await fireEvent.click(screen.getByRole('button', { name: 'Write your own for Positioning' }));
		expect(screen.getAllByRole('textbox')).toHaveLength(1);
		expect(field()!.value).toBe('');
		expect(screen.getByRole<HTMLButtonElement>('button', { name: 'Save' }).disabled).toBe(true);
	});

	test('a Domains instruction says it leaves the job list alone; the others do not', () => {
		show([topic('domains', 'Domains', 'No sales work.')]);
		expect(screen.getByRole('link', { name: 'Job Preferences' })).toBeTruthy();
		cleanup();
		show([topic('writing_style', 'Writing style', 'Keep it short.')]);
		expect(screen.queryByRole('link', { name: 'Job Preferences' })).toBeNull();
	});
});
