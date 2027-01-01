import { afterEach, describe, expect, test, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/svelte';

vi.mock('$app/forms', () => ({ enhance: () => ({ destroy() {} }) }));

import Page from './+page.svelte';

type Props = Parameters<typeof render<typeof Page>>[1];

const topic = (name: string, label: string, statement?: string) => ({
	topic: name,
	label,
	what: `What ${label} is about.`,
	usedBy: [{ key: 'chat', label: 'Assistant' }],
	live: statement ? { statement, statedAt: new Date('2026-12-01'), source: 'written here' } : null
});

function show(topics: ReturnType<typeof topic>[], hasEarlier = false) {
	render(Page, { data: { maxChars: 500, topics, hasEarlier }, form: null } as unknown as Props);
}

const field = () => screen.queryByRole<HTMLTextAreaElement>('textbox');

afterEach(cleanup);

describe('AI Instructions', () => {
	test('an example fills the empty field, and the next one goes after it', async () => {
		show([topic('writing_style', 'Writing style')]);
		expect(field()!.value).toBe('');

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

	test('text in one field stays while another is used, and only a filled one can be saved', async () => {
		show([topic('writing_style', 'Writing style'), topic('positioning', 'Positioning')]);
		expect(screen.queryByRole('button', { name: 'Save' })).toBeNull();

		await fireEvent.click(screen.getByRole('button', { name: 'No em dashes.' }));
		const positioning = screen.getByRole<HTMLTextAreaElement>('textbox', { name: 'Positioning' });
		await fireEvent.input(positioning, { target: { value: 'Lead with my last role.' } });
		expect(screen.getByRole<HTMLTextAreaElement>('textbox', { name: 'Writing style' }).value).toBe(
			'No em dashes.'
		);
		expect(screen.getAllByRole('button', { name: 'Save' })).toHaveLength(2);
	});

	test('says what an instruction is used for, on an empty card too', () => {
		show([topic('writing_style', 'Writing style'), topic('positioning', 'Positioning', 'Short.')]);
		expect(screen.getAllByText('Used for:')).toHaveLength(2);
		expect(screen.getAllByText('Assistant')).toHaveLength(2);
	});

	test('links to the earlier versions only when there are any', () => {
		const link = () => screen.queryByRole('link', { name: /earlier versions/ });
		show([topic('writing_style', 'Writing style')]);
		expect(link()).toBeNull();
		cleanup();

		show([topic('writing_style', 'Writing style')], true);
		expect(link()!.getAttribute('href')).toContain('/data/ai-changes');
	});
});
