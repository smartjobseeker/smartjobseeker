import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/svelte';

vi.mock('$app/state', () => ({ page: { route: { id: '/(app)/jobs/[id]' } } }));

import ChatGreeting from './ChatGreeting.svelte';
import { GREETINGS } from './agent-chat-greeting';
import type { ChatThread } from './agent-chat-thread.svelte';

const { text, questions } = GREETINGS['/jobs/[id]'];

describe('ChatGreeting', () => {
	const send = vi.fn();
	const focusInput = vi.fn();
	let chat: ChatThread;

	beforeEach(() => {
		vi.clearAllMocks();
		chat = { input: '', send } as unknown as ChatThread;
	});

	const show = (abilities: { capability: string; title: string }[] = []) =>
		render(ChatGreeting, { chat, abilities, focusInput });
	const pick = (question: string) =>
		fireEvent.click(screen.getByRole('button', { name: question }));

	it('greets for the page behind the chat', () => {
		show();
		expect(screen.getByText(text)).toBeTruthy();
		expect(screen.getAllByRole('button').map((b) => b.textContent?.trim())).toEqual(questions);
	});

	it('lists what it can change only when there is something', () => {
		const { unmount } = show();
		expect(screen.queryByRole('listitem')).toBeNull();
		unmount();
		show([{ capability: 'edit_job_details', title: 'Change the job details' }]);
		expect(screen.getByRole('listitem').textContent).toBe('Change the job details');
	});

	it('puts a question in the input, ready to send, without sending it', async () => {
		show();
		await pick(questions[0]);
		expect(chat.input).toBe(questions[0]);
		expect(focusInput).toHaveBeenCalledOnce();
		expect(send).not.toHaveBeenCalled();
	});

	it('swaps one question for another, and keeps what the user typed', async () => {
		show();
		await pick(questions[0]);
		await pick(questions[1]);
		expect(chat.input).toBe(questions[1]);
		chat.input = 'I start in May.';
		await pick(questions[0]);
		expect(chat.input).toBe(`I start in May.\n${questions[0]}`);
	});
});
