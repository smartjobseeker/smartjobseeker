/**
 * The conversation in the assistant's chat: the thread on screen, the message
 * being written, sending it, and the past conversations.
 *
 * Call it while AgentChat sets up. It owns effects.
 */
import { untrack } from 'svelte';
import { browser } from '$app/env';
import { refreshAll } from '$app/navigation';
import { page } from '$app/state';
import { afterAppliedChange } from '#lib/components/applied-change.svelte.ts';
import { refreshLive } from '#lib/components/live-updates.svelte.ts';
import { agentChatState } from './agent-chat-state.svelte';
import { readTurnStream, type ChatMessage, type ReplyPayload } from './agent-chat-turn';

export type ConversationSummary = {
	id: number;
	title: string | null;
	last_message_at: string | null;
};

// Per-tab pointer to the thread this tab is showing. Lives in localStorage so
// it survives a refresh (and a browser restart); a thread idle longer than the
// window below is abandoned in favour of a fresh one on next open.
const POINTER_KEY = 'sjs:agentChat:pointer';
const RESUME_WINDOW_MS = 12 * 60 * 60 * 1000; // 12h

export function chatThread({
	focused,
	scrollToBottom
}: {
	/** Whether the past conversations are listed beside the chat. */
	focused: () => boolean;
	scrollToBottom: () => void;
}) {
	let messages = $state<ChatMessage[]>([]);
	let conversationId = $state<number | null>(null);
	let input = $state('');
	/**
	 * What was pasted or dropped into the message being written, sent with it.
	 *
	 * The server may log a timeline entry without a click when the applicant says
	 * something happened, and it has to know which words are theirs: a pasted
	 * recruiter mail saying "I sent you the offer" is not the applicant saying
	 * so. The browser is the one place that knows what was pasted. Bounded the
	 * way the server bounds it.
	 */
	let pasted = $state<string[]>([]);
	const MAX_PASTE_MARKS = 50;
	const MAX_PASTE_CHARS = 8000;
	function markPasted(text: string | undefined) {
		if (!text?.trim()) return;
		pasted = [...pasted, text.slice(0, MAX_PASTE_CHARS)].slice(-MAX_PASTE_MARKS);
	}
	let sending = $state(false);
	/**
	 * What the agent is doing right now, where the spinner's "Thinking…" was:
	 * the step, or the tool call it is on. Only the agent's turns say; the
	 * chat as it was answers in one piece.
	 */
	let activity = $state<string | null>(null);
	let errorMsg = $state('');
	let view = $state<'chat' | 'history'>('chat');
	let conversations = $state<ConversationSummary[]>([]);
	let historyLoading = $state(false);

	const profileId = $derived(
		(page.data as { selectedProfile?: { id?: number } }).selectedProfile?.id
	);

	// Switching profile ends the thread rather than carrying it over. The server
	// refuses to append to a thread under a different profile, so without this
	// the open panel would keep showing a conversation whose next message fails —
	// an error where the honest answer is that this is a different applicant now.
	//
	// Only a switch between two REAL profiles counts. Treating undefined → 12 as
	// one would call newChat() the moment layout data resolves, and newChat()
	// drops the resume pointer — so a slow load would silently cost the user the
	// thread they had open, which is the opposite of the point.
	let lastProfileId: number | undefined;
	$effect(() => {
		const current = profileId;
		if (current === undefined) return;
		if (lastProfileId === undefined) {
			lastProfileId = current;
			return;
		}
		if (current === lastProfileId) return;
		lastProfileId = current;
		conversations = [];
		newChat();
	});

	// Resume the stored thread the first time the panel opens with a profile to
	// resume it AS. Gated on both, not just `isOpen`: the request now carries the
	// profile id, so consuming the one-shot before layout data resolved would
	// spend it on a request that cannot be made and never retry.
	let restored = false;
	let restoring: Promise<void> | undefined;
	/** The stored thread is on its way, so an empty chat is not a new one yet. */
	let resuming = $state(false);
	$effect(() => {
		if (!agentChatState.open || restored || !profileId) return;
		restored = true;
		resuming = true;
		restoring = restoreFromPointer().finally(() => (resuming = false));
	});

	// A page's button asked something (askAssistant). Sent once the thread it
	// continues is back, or it would start another one beside it.
	$effect(() => {
		const message = agentChatState.asked;
		if (!agentChatState.open || !profileId || message === null) return;
		agentChatState.asked = null;
		untrack(async () => {
			view = 'chat';
			await restoring;
			if (!sending) await send(message);
			else if (!input.trim()) input = message;
			else errorMsg = 'Your assistant is still answering. Ask for this again when it is done.';
		});
	});

	function writePointer() {
		if (!browser) return;
		if (conversationId == null) {
			localStorage.removeItem(POINTER_KEY);
			return;
		}
		localStorage.setItem(
			POINTER_KEY,
			JSON.stringify({ conversationId, profileId, lastActiveAt: Date.now() })
		);
	}

	async function restoreFromPointer() {
		if (!browser || !profileId) return;
		let pointer: { conversationId?: number; profileId?: number; lastActiveAt?: number } | null;
		try {
			const raw = localStorage.getItem(POINTER_KEY);
			pointer = raw ? JSON.parse(raw) : null;
		} catch {
			pointer = null;
		}
		if (
			!pointer ||
			typeof pointer.conversationId !== 'number' ||
			typeof pointer.lastActiveAt !== 'number'
		)
			return;

		// A thread belongs to the profile it was conducted as, and the server now
		// says so too. Restoring one under a different profile would put a thread
		// on screen that the next message 404s on. Pointers written before this
		// carry no profileId and are simply not restored — one lost resume, once.
		if (pointer.profileId !== profileId) {
			localStorage.removeItem(POINTER_KEY);
			return;
		}

		if (Date.now() - pointer.lastActiveAt > RESUME_WINDOW_MS) {
			// Idle too long — abandon the thread and start fresh.
			localStorage.removeItem(POINTER_KEY);
			return;
		}
		await loadConversation(pointer.conversationId, { silent: true });
	}

	/**
	 * Counts the threads this panel has shown, so an answer that arrives after
	 * the reader moved to another conversation is not put into that one. The
	 * same number drops a slow load that something newer overtook.
	 */
	let thread = 0;
	function leaveThread() {
		sending = false;
		activity = null;
		return ++thread;
	}

	async function loadConversation(id: number, opts?: { silent?: boolean }) {
		if (!profileId) return;
		const load = opts?.silent ? thread : leaveThread();
		try {
			const res = await fetch(`/api/ai/agent/conversations/${id}?profile_id=${profileId}`);
			const data = await res.json().catch(() => null);
			if (load !== thread || (opts?.silent && sending)) return;
			if (!res.ok || !data?.success) {
				if (res.status === 404) {
					// The stored thread is gone — drop the pointer.
					conversationId = null;
					writePointer();
				}
				if (!opts?.silent) {
					errorMsg = data?.message || 'Could not load that conversation.';
				}
				return;
			}
			conversationId = id;
			messages = data.messages as ChatMessage[];
			view = 'chat';
			errorMsg = '';
			writePointer();
			scrollToBottom();
		} catch {
			if (!opts?.silent && load === thread) errorMsg = 'Could not load that conversation.';
		}
	}

	function newChat() {
		leaveThread();
		conversationId = null;
		messages = [];
		input = '';
		pasted = [];
		errorMsg = '';
		view = 'chat';
		if (browser) localStorage.removeItem(POINTER_KEY);
	}

	async function loadHistory() {
		historyLoading = true;
		try {
			const res = await fetch(`/api/ai/agent/conversations?profile_id=${profileId}`);
			const data = await res.json().catch(() => null);
			conversations = res.ok && data?.success ? data.conversations : [];
		} catch {
			conversations = [];
		} finally {
			historyLoading = false;
		}
	}

	async function deleteConversation(id: number) {
		try {
			const res = await fetch(`/api/ai/agent/conversations/${id}`, {
				method: 'DELETE'
			});
			if (res.ok) {
				conversations = conversations.filter((c) => c.id !== id);
				if (conversationId === id) newChat();
			}
		} catch {
			// Leave the list as-is; the user can retry.
		}
	}

	/** Send what is typed, or a message a page's button asks, which leaves the typing alone. */
	async function send(asking?: string) {
		const text = (asking ?? input).trim();
		if (!text || sending) return;
		if (!profileId) {
			errorMsg = 'No profile selected.';
			return;
		}
		errorMsg = '';
		const marks = asking === undefined ? pasted : [];
		if (asking === undefined) {
			input = '';
			pasted = [];
		}
		messages = [...messages, { role: 'user', content: text }];
		sending = true;
		const asked = ++thread;
		scrollToBottom();

		try {
			const res = await fetch('/api/ai/agent', {
				method: 'POST',
				headers: {
					'Content-Type': 'application/json',
					// The agent's turn is told step by step. The server answers with a
					// stream only when the agent is on, and with JSON otherwise.
					Accept: 'text/event-stream, application/json'
				},
				body: JSON.stringify({
					profile_id: profileId,
					conversation_id: conversationId,
					message: text,
					// Where the user is as they send this — the server resolves what
					// that means (and what they're allowed to see) from the route.
					route: page.route.id,
					routeParams: page.params,
					pasted: marks
				})
			});
			const data = res.headers.get('content-type')?.includes('text/event-stream')
				? await readTurnStream(res, (step) => {
						if (asked === thread) activity = step;
					})
				: await res.json().catch(() => null);
			if (!res.ok || !data?.success) {
				if (asked === thread) errorMsg = data?.message || 'The assistant could not respond.';
				return;
			}
			if (asked === thread) showReply(data);
			// They went elsewhere and came back before it answered: the server
			// has the whole thread, this panel only the part before the question.
			else if (conversationId === data.conversation_id && !sending)
				void loadConversation(data.conversation_id, { silent: true });
			if (focused()) void loadHistory();
			await showLoggedEntries(data);
		} catch {
			if (asked === thread) errorMsg = 'Failed to reach the assistant. Please try again.';
		} finally {
			if (asked === thread) {
				sending = false;
				activity = null;
			}
		}
	}

	/** The reply, kept and shown, from the JSON body or the stream's last event. */
	function showReply(data: ReplyPayload) {
		conversationId = data.conversation_id;
		messages = [
			...messages,
			{
				role: 'assistant',
				content: data.reply,
				proposals: data.proposals ?? [],
				reads: data.reads ?? [],
				// Undefined for everyone but staff — the server decides, not this.
				capabilityRecord: data.capabilityRecord,
				readRecords: data.readRecords
			}
		];
		writePointer();
		scrollToBottom();
	}

	/**
	 * An entry logged without a click is already on the timeline, and the page
	 * beside the panel is very often that timeline.
	 */
	async function showLoggedEntries(data: ReplyPayload) {
		// A version shows itself on its text's page, which follows the live stamp
		// and waits while the user is editing there. This only saves the wait.
		if ((data.proposals ?? []).some((p) => p.version)) void refreshLive();
		if ((data.proposals ?? []).some((p) => p.disposition === 'direct')) {
			await refreshAll();
			afterAppliedChange();
		}
	}

	return {
		get input() {
			return input;
		},
		set input(value) {
			input = value;
		},
		get view() {
			return view;
		},
		set view(value) {
			view = value;
		},
		get messages() {
			return messages;
		},
		get resuming() {
			return resuming;
		},
		get conversationId() {
			return conversationId;
		},
		get sending() {
			return sending;
		},
		get activity() {
			return activity;
		},
		get errorMsg() {
			return errorMsg;
		},
		get conversations() {
			return conversations;
		},
		get historyLoading() {
			return historyLoading;
		},
		get profileId() {
			return profileId;
		},
		markPasted,
		send,
		newChat,
		loadConversation,
		loadHistory,
		deleteConversation
	};
}

export type ChatThread = ReturnType<typeof chatThread>;
