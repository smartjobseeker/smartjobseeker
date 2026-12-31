import { flushSync } from 'svelte';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('$app/state', () => ({
	page: { data: { selectedProfile: { id: 12 } }, route: { id: '/' }, params: {} }
}));
vi.mock('$app/navigation', () => ({ refreshAll: async () => {} }));
vi.mock('#lib/components/applied-change.svelte.ts', () => ({ afterAppliedChange: vi.fn() }));
vi.mock('#lib/components/live-updates.svelte.ts', () => ({ refreshLive: vi.fn() }));

import { agentChatState, askAssistant } from './agent-chat-state.svelte';
import { chatThread } from './agent-chat-thread.svelte';

describe('a request from a page while the assistant is still answering', () => {
	let chat: ReturnType<typeof chatThread>;
	let stop: () => void;
	const fetched = vi.fn(() => new Promise<Response>(() => {}));

	beforeEach(() => {
		localStorage.clear();
		vi.stubGlobal('fetch', fetched);
		fetched.mockClear();
		stop = $effect.root(() => {
			chat = chatThread({ focused: () => false, scrollToBottom: () => {} });
		});
	});
	afterEach(() => {
		stop();
		agentChatState.open = false;
		vi.unstubAllGlobals();
	});

	/** The first request is on its way and never answered. */
	async function busy() {
		askAssistant('Write it.');
		flushSync();
		await vi.waitFor(() => expect(chat.sending).toBe(true));
	}

	it('is put in the empty chat field', async () => {
		await busy();
		askAssistant('Review it.');
		flushSync();
		await vi.waitFor(() => expect(chat.input).toBe('Review it.'));
		expect(chat.errorMsg).toBe('');
	});

	it('says to ask again when something is typed there', async () => {
		await busy();
		chat.input = 'Also the';
		askAssistant('Review it.');
		flushSync();
		await vi.waitFor(() => expect(chat.errorMsg).toContain('still answering'));
		expect(chat.input).toBe('Also the');
		expect(fetched).toHaveBeenCalledTimes(1);
	});
});

describe('opening the chat with a thread to go back to', () => {
	let stop: () => void;
	beforeEach(() => localStorage.clear());
	afterEach(() => {
		stop();
		agentChatState.open = false;
		vi.unstubAllGlobals();
	});

	it('is resuming until the thread is there', async () => {
		localStorage.setItem(
			'sjs:agentChat:pointer',
			JSON.stringify({ conversationId: 7, profileId: 12, lastActiveAt: Date.now() })
		);
		let answer!: (res: Response) => void;
		vi.stubGlobal('fetch', () => new Promise<Response>((resolve) => (answer = resolve)));
		let chat!: ReturnType<typeof chatThread>;
		stop = $effect.root(() => {
			chat = chatThread({ focused: () => false, scrollToBottom: () => {} });
		});
		agentChatState.open = true;
		flushSync();
		expect(chat.resuming).toBe(true);
		answer(Response.json({ success: true, messages: [{ role: 'user', content: 'Hello' }] }));
		await vi.waitFor(() => expect(chat.resuming).toBe(false));
		expect(chat.messages).toHaveLength(1);
	});
});
