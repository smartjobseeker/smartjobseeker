<script lang="ts">
	import { page } from '$app/state';
	import { afterNavigate, goto, refreshAll } from '$app/navigation';
	import { afterAppliedChange } from '#lib/components/applied-change.svelte.ts';
	import { match, resolve } from '$app/paths';
	import { tick, untrack } from 'svelte';
	import { browser } from '$app/env';
	import { renderSafeMarkdown } from '#lib/utils/safe-markdown.ts';
	import { timeAgo } from '#lib/format.ts';
	import {
		agentChatState,
		chatCoversPage,
		chatPanel,
		isDesktopChat,
		rememberChatLayout,
		restoreChatLayout,
		type ChatMode
	} from './agent-chat-state.svelte';
	import { DEFAULT_PANEL_WIDTH, MIN_PANEL_WIDTH } from './agent-chat-layout';
	import AutoGrowTextarea from '#lib/components/AutoGrowTextarea.svelte';
	import CopyButton from './CopyButton.svelte';
	import ProposalCard, { type Proposal } from './ProposalCard.svelte';
	import VersionReceipt from './VersionReceipt.svelte';
	import { refreshLive } from '#lib/components/live-updates.svelte.ts';
	import CapabilityTrace from './CapabilityTrace.svelte';
	import type { CapabilityRecord } from '#lib/server/ai-chat/capability-record.ts';
	import type { ReadRecord } from '#lib/server/documents/retrieval-record.ts';
	import type { TurnEvent, TurnNode } from '#lib/server/ai-chat/agent/events.ts';
	import { FontAwesomeIcon } from '@fortawesome/svelte-fontawesome';
	import {
		faChevronLeft,
		faClockRotateLeft,
		faComments,
		faDownLeftAndUpRightToCenter,
		faPaperPlane,
		faPlus,
		faRobot,
		faTrash,
		faUpRightAndDownLeftFromCenter,
		faXmark
	} from '@fortawesome/free-solid-svg-icons';

	/** A card, or, with `version`, a text's new version that is on its page already. */
	type ChatProposal = Proposal & { version?: { label: string; path: string } | null };
	type ChatMessage = {
		role: 'user' | 'assistant';
		content: string;
		/**
		 * Edits this turn suggested, each awaiting its own decision. A turn asked
		 * to fix a field and rewrite a text proposes both, as two cards.
		 */
		proposals?: ChatProposal[];
		/**
		 * What the turn read before answering, in the user's terms (the agent's
		 * turns only; see planning/ASSISTANT-AGENT.md). Shown as a line under
		 * the reply, so what the assistant had in front of it is never a guess.
		 */
		reads?: { tool: string; label: string }[];
		/**
		 * Why this turn could propose what it did, and its reads in full. Present
		 * only for staff — the server omits them for everyone else, so their
		 * absence is the gate.
		 */
		capabilityRecord?: CapabilityRecord;
		readRecords?: ReadRecord[];
	};
	/** The reply as the server answers it, from the JSON body or the stream's last event. */
	type ReplyPayload = {
		success: true;
		reply: string;
		conversation_id: number;
		title: string | null;
		message_id: number;
		proposals?: ChatProposal[];
		reads?: { tool: string; label: string }[];
		capabilityRecord?: CapabilityRecord;
		readRecords?: ReadRecord[];
	};
	type ConversationSummary = {
		id: number;
		title: string | null;
		last_message_at: string | null;
	};

	// Per-tab pointer to the thread this tab is showing. Lives in localStorage so
	// it survives a refresh (and a browser restart); a thread idle longer than the
	// window below is abandoned in favour of a fresh one on next open.
	const POINTER_KEY = 'sjs:agentChat:pointer';
	const RESUME_WINDOW_MS = 12 * 60 * 60 * 1000; // 12h

	// Open-state is shared so other entry points (e.g. the mobile menu) can
	// toggle the assistant; scrolls to the bottom whenever it opens. The restore
	// itself lives below, with the profile it needs.
	let isOpen = $derived(agentChatState.open);
	$effect(() => {
		if (!isOpen) return;
		scrollToBottom();
		focusInput();
	});

	restoreChatLayout();
	let panel = $derived(chatPanel());
	let desktop = $derived(isDesktopChat());
	/** The chat has the page's place, with the past conversations beside it. */
	let focused = $derived(desktop && agentChatState.mode === 'focus');
	/** The conversation's reading width. Only focus is ever wider. */
	const COLUMN = 'mx-auto w-full max-w-[760px]';
	let panelEl = $state<HTMLElement>();
	let launcherEl = $state<HTMLButtonElement>();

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
	const STEP_LABELS: Record<TurnNode, string> = {
		prepare: 'Reading the page…',
		agent: 'Thinking…',
		tools: 'Looking things up…',
		finish: 'Writing it down…'
	};
	let errorMsg = $state('');
	let scrollEl = $state<HTMLDivElement>();
	let view = $state<'chat' | 'history'>('chat');
	let conversations = $state<ConversationSummary[]>([]);
	let historyLoading = $state(false);

	// Label for the "the assistant can see this page" chip. Purely cosmetic — the
	// context itself is resolved server-side from the route.
	let pageContext = $derived((page.data as { chatContext?: { label?: string } }).chatContext);
	let profileId = $derived(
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
	$effect(() => {
		if (!isOpen || restored || !profileId) return;
		restored = true;
		restoring = restoreFromPointer();
	});

	// A page's button asked something (askAssistant). Sent once the thread it
	// continues is back, or it would start another one beside it.
	$effect(() => {
		const message = agentChatState.asked;
		if (!isOpen || !profileId || message === null) return;
		agentChatState.asked = null;
		untrack(async () => {
			view = 'chat';
			await restoring;
			if (!sending) await send(message);
			else if (!input.trim()) input = message;
		});
	});

	// A page's button wants the user to type here (openAssistant).
	$effect(() => {
		if (!agentChatState.typeHere) return;
		untrack(() => {
			view = 'chat';
			focusInput();
		});
	});

	/**
	 * What this page's assistant could propose, for the empty state to say so.
	 *
	 * The panel's whole write half was undiscoverable: nothing anywhere told a
	 * user that a job page will offer to rewrite the posting, or that an
	 * application page will move it through its stages. They had to guess, and
	 * the prompt-side answer to "what can you do" is only reachable by asking.
	 *
	 * Resolved server-side per route — the list is what a turn sent from here
	 * would actually be allowed to do, `authorize` included, rather than what
	 * the route declares. Fetched once per route while the panel is open and the
	 * thread is empty, because each entry costs the server a read of the row's
	 * current values.
	 */
	let abilities = $state<{ capability: string; title: string }[]>([]);
	// Params and not only the route id: /jobs/[id] is one route and two answers,
	// because one of those jobs may be theirs to edit and the next one not.
	let abilitiesKey: string | undefined;

	$effect(() => {
		const route = page.route.id;
		const params = page.params;
		const profile = profileId;
		// Reading `messages.length` here is what re-arms this after newChat().
		if (!isOpen || !profile || messages.length > 0) return;
		const key = `${profile}|${route}|${JSON.stringify(params)}`;
		if (abilitiesKey === key) return;
		abilitiesKey = key;
		loadAbilities(profile, route ?? null, params);
	});

	async function loadAbilities(
		profile: number,
		route: string | null,
		params: Record<string, string>
	) {
		try {
			// Built by hand rather than with URLSearchParams: this is a one-shot
			// string on the way to fetch(), and the reactive replacement the lint
			// rule asks for is state this never becomes.
			const query = [
				`profile_id=${profile}`,
				`params=${encodeURIComponent(JSON.stringify(params))}`,
				...(route ? [`route=${encodeURIComponent(route)}`] : [])
			].join('&');
			const res = await fetch(`/api/ai/agent/abilities?${query}`);
			const data = await res.json().catch(() => null);
			// A failure is silence, not an error: this is an addition to the empty
			// state, and the sentence it decorates stands on its own.
			abilities = res.ok && data?.success ? (data.here ?? []) : [];
		} catch {
			abilities = [];
		}
	}

	async function scrollToBottom() {
		await tick();
		if (scrollEl) scrollEl.scrollTop = scrollEl.scrollHeight;
	}

	/** Ready to type. Not on a phone, where it would throw the keyboard up. */
	async function focusInput() {
		await tick();
		if (isDesktopChat()) panelEl?.querySelector('textarea')?.focus();
	}

	/**
	 * Change the chat's size without losing the reader's place: another width
	 * wraps every message differently, so the same scroll offset would show
	 * another part of the conversation.
	 */
	async function keepPlace(change: () => void) {
		const el = scrollEl;
		if (!el) {
			change();
			await scrollToBottom();
			return;
		}
		const atBottom = el.scrollHeight - el.scrollTop - el.clientHeight < 40;
		const offset = (node: Element) =>
			node.getBoundingClientRect().top - el.getBoundingClientRect().top;
		const reading = [...el.querySelectorAll('[data-message]')].find(
			(node) => offset(node) + node.clientHeight > 0
		);
		const before = reading ? offset(reading) : 0;
		change();
		await tick();
		if (atBottom) el.scrollTop = el.scrollHeight;
		else if (reading) el.scrollTop += offset(reading) - before;
	}

	async function setMode(mode: ChatMode) {
		await keepPlace(() => {
			agentChatState.mode = mode;
			// Focus lists the past conversations beside the chat instead.
			view = 'chat';
		});
		rememberChatLayout();
		focusInput();
	}

	// Going to another page is wanting to see it: the chat steps aside, or
	// closes where it fills the screen. Not remembered as a choice of mode.
	afterNavigate(({ from, to, type }) => {
		if (type === 'enter' || !chatCoversPage()) return;
		if (from?.url.pathname === to?.url.pathname) return;
		if (isDesktopChat()) void keepPlace(() => (agentChatState.mode = 'side'));
		else closeChat();
	});

	// The page behind keeps its scroll position, and its scrollbar would stand
	// next to the chat's own.
	$effect(() => {
		if (!chatCoversPage()) return;
		const root = document.documentElement;
		root.style.overflow = 'hidden';
		return () => (root.style.overflow = '');
	});

	/**
	 * A link to a page of the app opens here, beside the chat. The markdown
	 * renderer gives every link a new tab, which is right for the others.
	 */
	function openAppLinksHere(node: HTMLElement) {
		async function onClick(e: MouseEvent) {
			if (e.button !== 0 || e.ctrlKey || e.metaKey || e.shiftKey || e.altKey) return;
			const link = (e.target as Element).closest<HTMLAnchorElement>('.agent-md a[href]');
			if (!link || link.origin !== location.origin) return;
			e.preventDefault();
			const { href } = link;
			const route = await match(new URL(href)).catch(() => null);
			// The link is already resolved: the assistant wrote it, and `match` knows it.
			// eslint-disable-next-line svelte/no-navigation-without-resolve
			if (route?.id.startsWith('/(app)/')) await goto(href);
			else window.open(href, '_blank', 'noopener');
		}
		node.addEventListener('click', onClick);
		return () => node.removeEventListener('click', onClick);
	}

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

	function openHistory() {
		view = 'history';
		loadHistory();
	}

	$effect(() => {
		if (isOpen && focused && profileId) untrack(() => loadHistory());
	});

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

	function startNewChat() {
		newChat();
		focusInput();
	}

	async function pickConversation(id: number) {
		await loadConversation(id);
		focusInput();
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
			if (focused) void loadHistory();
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

	/**
	 * The agent's turn as the server streams it: one event per `data:` line,
	 * the steps and the tool calls as they happen, then the reply or the error
	 * as the last one. Read with fetch rather than EventSource, which cannot
	 * POST. What comes back is the payload the JSON branch answers with, or
	 * the failure it would have answered with.
	 */
	async function readTurnStream(
		res: Response,
		onStep: (activity: string) => void
	): Promise<ReplyPayload | { success: false; message: string } | null> {
		const reader = res.body?.getReader();
		if (!reader) return null;
		const decoder = new TextDecoder();
		let buffer = '';
		for (;;) {
			const { value, done } = await reader.read();
			if (done) break;
			buffer += decoder.decode(value, { stream: true });
			let at: number;
			while ((at = buffer.indexOf('\n\n')) !== -1) {
				const frame = buffer.slice(0, at);
				buffer = buffer.slice(at + 2);
				const line = frame.split('\n').find((l) => l.startsWith('data: '));
				if (!line) continue;
				const event = JSON.parse(line.slice('data: '.length)) as TurnEvent;
				if (event.type === 'step') {
					if (STEP_LABELS[event.node]) onStep(STEP_LABELS[event.node]);
				} else if (event.type === 'tool') {
					if (event.status === 'started') onStep(`${event.label}…`);
				} else if (event.type === 'reply') {
					return event as unknown as ReplyPayload;
				} else if (event.type === 'error') {
					return { success: false, message: event.message };
				}
			}
		}
		return { success: false, message: 'The assistant stopped before answering.' };
	}

	function onKeydown(e: KeyboardEvent) {
		if (e.key === 'Enter' && !e.shiftKey) {
			e.preventDefault();
			send();
		}
	}

	function closeChat() {
		agentChatState.open = false;
	}

	/** Show a page the chat may be standing in front of, or on another one. */
	async function openPage(path: string) {
		if (page.url.pathname === path) {
			if (isDesktopChat()) await setMode('side');
			else closeChat();
			return;
		}
		// The server wrote the path, from the row's own id.
		// eslint-disable-next-line svelte/no-navigation-without-resolve
		await goto(path);
	}

	const shortcut = browser && /Mac|iP/.test(navigator.platform) ? '⌘J' : 'Ctrl+J';

	/**
	 * Ctrl/⌘+J opens the chat, and switches its mode once it is open. Esc steps
	 * back from focus to the side panel. It closes the side panel only from
	 * inside: the page beside it is in use, and has its own things to escape.
	 */
	async function onWindowKeydown(e: KeyboardEvent) {
		if (e.key.toLowerCase() === 'j' && (e.ctrlKey || e.metaKey) && !e.altKey && !e.shiftKey) {
			e.preventDefault();
			if (!agentChatState.open) agentChatState.open = true;
			else if (desktop) await setMode(focused ? 'side' : 'focus');
			return;
		}
		if (e.key !== 'Escape' || !agentChatState.open || e.defaultPrevented) return;
		if (focused) {
			await setMode('side');
		} else if (!desktop || panelEl?.contains(document.activeElement)) {
			closeChat();
			await tick();
			launcherEl?.focus();
		}
	}

	function setWidth(width: number) {
		const fits = Math.min(panel.maxWidth, Math.max(MIN_PANEL_WIDTH, width));
		void keepPlace(() => (agentChatState.width = fits));
	}

	function onHandleMove(e: PointerEvent & { currentTarget: HTMLElement }) {
		if (!panelEl || !e.currentTarget.hasPointerCapture(e.pointerId)) return;
		setWidth(panelEl.getBoundingClientRect().right - e.clientX);
	}

	function onHandleKey(e: KeyboardEvent) {
		if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return;
		e.preventDefault();
		setWidth(panel.width + (e.key === 'ArrowLeft' ? 20 : -20));
		rememberChatLayout();
	}
</script>

<svelte:window bind:innerWidth={agentChatState.windowWidth} onkeydown={onWindowKeydown} />

<!-- Launcher — desktop only; on mobile the assistant opens from the menu -->
{#if !isOpen}
	<button
		bind:this={launcherEl}
		type="button"
		onclick={() => (agentChatState.open = true)}
		title="Your AI assistant ({shortcut})"
		class="fixed right-6 bottom-6 z-40 hidden h-12 w-12 items-center justify-center rounded-full bg-[var(--dash-primary)] text-white opacity-60 shadow-lg transition-all hover:scale-105 hover:bg-[var(--dash-primary-hover)] hover:opacity-100 focus-visible:opacity-100 lg:flex"
		aria-label="Open assistant"
	>
		<FontAwesomeIcon icon={faRobot} class="h-5 w-5" />
	</button>
{/if}

{#snippet historyList()}
	<div class="min-h-0 flex-1 overflow-y-auto overscroll-contain px-2 py-2">
		{#if historyLoading && conversations.length === 0}
			<p class="py-6 text-center text-sm text-[var(--dash-text-muted)]">Loading…</p>
		{:else if conversations.length === 0}
			<p class="py-6 text-center text-sm text-[var(--dash-text-muted)]">
				No past conversations yet.
			</p>
		{:else}
			{#each conversations as c (c.id)}
				<div
					class="group flex items-center gap-2 rounded-lg px-2 py-2 transition-colors hover:bg-[var(--dash-bg)] {c.id ===
					conversationId
						? 'bg-[var(--dash-bg)]'
						: ''}"
				>
					<button
						type="button"
						onclick={() => pickConversation(c.id)}
						aria-current={c.id === conversationId}
						class="min-w-0 flex-1 text-left"
					>
						<span class="block truncate text-sm text-[var(--dash-text)]">
							{c.title || 'Untitled chat'}
						</span>
						<span class="block text-[11px] text-[var(--dash-text-muted)]">
							{timeAgo(c.last_message_at)}
						</span>
					</button>
					<button
						type="button"
						onclick={() => deleteConversation(c.id)}
						class="shrink-0 p-1.5 text-[var(--dash-text-muted)] opacity-0 transition-all group-hover:opacity-100 hover:text-[var(--dash-error)] focus-visible:opacity-100 max-lg:opacity-100"
						aria-label="Delete conversation"
						title="Delete"
					>
						<FontAwesomeIcon icon={faTrash} class="h-3.5 w-3.5" />
					</button>
				</div>
			{/each}
		{/if}
	</div>
{/snippet}

<!-- Panel: beside the page, in its place (focus), or the whole screen (below lg) -->
{#if isOpen}
	<aside
		bind:this={panelEl}
		aria-label="Your AI assistant"
		class="fixed top-[var(--imp-offset,0px)] right-0 bottom-0 z-50 flex bg-[var(--dash-card)] lg:top-[calc(65px+var(--imp-offset,0px))] lg:z-30 {chatCoversPage()
			? 'left-0 lg:left-56'
			: 'border-l border-[var(--dash-border)]'} {chatCoversPage() || panel.pushes
			? ''
			: 'shadow-[0_0_30px_rgba(0,0,0,0.3)]'}"
		style:width={chatCoversPage() ? undefined : `${panel.width}px`}
	>
		{#if focused}
			<div class="flex w-60 shrink-0 flex-col border-r border-[var(--dash-border)]">
				<div class="shrink-0 px-2 pt-3">
					<button
						type="button"
						onclick={startNewChat}
						class="flex w-full items-center gap-2 rounded-lg border border-[var(--dash-border)] px-3 py-2 text-sm text-[var(--dash-text)] transition-colors hover:bg-[var(--dash-bg)]"
					>
						<FontAwesomeIcon icon={faPlus} class="h-3.5 w-3.5" />
						New chat
					</button>
				</div>
				{@render historyList()}
			</div>
		{:else if desktop}
			<!-- A separator that can be moved is a control, by ARIA's own definition -->
			<!-- svelte-ignore a11y_no_noninteractive_tabindex, a11y_no_noninteractive_element_interactions -->
			<div
				role="separator"
				aria-orientation="vertical"
				aria-label="Resize the assistant"
				aria-valuemin={MIN_PANEL_WIDTH}
				aria-valuemax={panel.maxWidth}
				aria-valuenow={panel.width}
				tabindex="0"
				title="Drag to resize, double-click to reset"
				class="absolute inset-y-0 -left-1 z-10 w-2 cursor-col-resize touch-none transition-colors hover:bg-[var(--dash-primary)]/40 focus-visible:bg-[var(--dash-primary)]/40 focus-visible:outline-none active:bg-[var(--dash-primary)]/60"
				onpointerdown={(e) => {
					e.preventDefault();
					e.currentTarget.setPointerCapture(e.pointerId);
				}}
				onpointermove={onHandleMove}
				onlostpointercapture={rememberChatLayout}
				ondblclick={() => {
					setWidth(DEFAULT_PANEL_WIDTH);
					rememberChatLayout();
				}}
				onkeydown={onHandleKey}
			></div>
		{/if}
		<div class="flex min-w-0 flex-1 flex-col">
			<!-- Header -->
			<div
				class="flex shrink-0 items-center justify-between border-b border-[var(--dash-border)] px-4 py-3"
			>
				<div class="flex min-w-0 items-center gap-2">
					{#if view === 'history'}
						<button
							type="button"
							onclick={() => (view = 'chat')}
							class="-ml-1 p-1 text-[var(--dash-text-muted)] transition-colors hover:text-[var(--dash-text)]"
							aria-label="Back to chat"
						>
							<FontAwesomeIcon icon={faChevronLeft} class="h-4 w-4" />
						</button>
						<h3 class="text-sm font-semibold text-[var(--dash-text)]">History</h3>
					{:else}
						<FontAwesomeIcon icon={faComments} class="h-4 w-4 text-[var(--dash-primary)]" />
						<h3 class="text-sm font-semibold text-[var(--dash-text)]">Your AI assistant</h3>
					{/if}
				</div>
				<div class="flex shrink-0 items-center gap-1">
					{#if view === 'chat' && !focused}
						<button
							type="button"
							onclick={startNewChat}
							class="p-1 text-[var(--dash-text-muted)] transition-colors hover:text-[var(--dash-text)]"
							aria-label="New chat"
							title="New chat"
						>
							<FontAwesomeIcon icon={faPlus} class="h-4 w-4" />
						</button>
						<button
							type="button"
							onclick={openHistory}
							class="p-1 text-[var(--dash-text-muted)] transition-colors hover:text-[var(--dash-text)]"
							aria-label="Conversation history"
							title="History"
						>
							<FontAwesomeIcon icon={faClockRotateLeft} class="h-4 w-4" />
						</button>
					{/if}
					{#if desktop}
						<button
							type="button"
							onclick={() => setMode(focused ? 'side' : 'focus')}
							class="p-1 text-[var(--dash-text-muted)] transition-colors hover:text-[var(--dash-text)]"
							aria-label={focused ? 'Show the chat beside the page' : 'Focus on the chat'}
							title="{focused ? 'Show beside the page' : 'Focus on the chat'} ({shortcut})"
						>
							<!-- Two icons, since the component does not redraw when its icon changes -->
							{#if focused}
								<FontAwesomeIcon icon={faDownLeftAndUpRightToCenter} class="h-4 w-4" />
							{:else}
								<FontAwesomeIcon icon={faUpRightAndDownLeftFromCenter} class="h-4 w-4" />
							{/if}
						</button>
					{/if}
					<button
						type="button"
						onclick={closeChat}
						class="p-1 text-[var(--dash-text-muted)] transition-colors hover:text-[var(--dash-text)]"
						aria-label="Close assistant"
					>
						<FontAwesomeIcon icon={faXmark} class="h-4 w-4" />
					</button>
				</div>
			</div>

			{#if view === 'history'}
				{@render historyList()}
			{:else}
				<!-- Page-awareness hint, plus the thread's id: the handle to quote when
           reporting a bad answer, and what `agent_messages.conversation_id`
           is keyed on when digging one up. Absent until the first reply,
           because until then there is no stored conversation. -->
				{#if pageContext?.label || conversationId != null}
					<div
						class="shrink-0 border-b border-[var(--dash-border)] text-[11px] text-[var(--dash-text-muted)]"
					>
						<div class="{COLUMN} flex items-center gap-3 px-4 py-1.5">
							{#if pageContext?.label}
								<span class="truncate">
									Looking at: <span class="text-[var(--dash-text-secondary)]">
										{pageContext.label}
									</span>
								</span>
							{/if}
							{#if conversationId != null}
								<span class="ml-auto shrink-0">
									<CopyButton
										text={String(conversationId)}
										label="#{conversationId}"
										size="sm"
										title="Conversation ID — copy it to refer to this chat"
									/>
								</span>
							{/if}
						</div>
					</div>
				{/if}

				<!-- Messages -->
				<div
					bind:this={scrollEl}
					{@attach openAppLinksHere}
					class="min-h-0 flex-1 overflow-y-auto overscroll-contain"
				>
					<div class="{COLUMN} space-y-3 px-4 py-3">
						{#if messages.length === 0}
							<div class="py-6 text-sm text-[var(--dash-text-muted)]">
								<p class="text-center">
									Ask me anything about your job search — your profile, this page, or what to do
									next.
								</p>
								{#if abilities.length}
									<p class="mt-4 text-xs">
										On this page I can also suggest changes for you to apply:
									</p>
									<ul class="mt-1.5 space-y-1 text-xs">
										{#each abilities as ability (ability.capability)}
											<li class="flex gap-1.5">
												<span aria-hidden="true">•</span>
												<span>{ability.title}</span>
											</li>
										{/each}
									</ul>
								{/if}
								<p class="mt-4 text-center text-xs">
									<a
										href={resolve('guide')}
										class="underline underline-offset-2 hover:text-[var(--dash-text-secondary)]"
									>
										What Smart Job Seeker can do
									</a>
								</p>
							</div>
						{/if}
						{#each messages as msg, i (i)}
							{#if msg.role === 'user'}
								<div class="flex justify-end" data-message>
									<div
										class="max-w-[85%] rounded-2xl rounded-br-sm bg-[var(--dash-primary)] px-3 py-2 text-sm whitespace-pre-wrap text-white"
									>
										{msg.content}
									</div>
								</div>
							{:else}
								<div class="flex justify-start" data-message>
									<div class="max-w-[90%] min-w-0">
										<div
											class="agent-md rounded-2xl rounded-bl-sm bg-[var(--dash-bg)] px-3 py-2 text-sm text-[var(--dash-text)]"
										>
											<!-- Assistant output. renderSafeMarkdown escapes raw HTML and allowlists link -->
											<!-- schemes. -->
											<!-- eslint-disable-next-line svelte/no-at-html-tags -->
											{@html renderSafeMarkdown(msg.content)}
										</div>
										{#each msg.proposals ?? [] as proposal (proposal.id)}
											{#if proposal.version}
												<VersionReceipt
													version={proposal.version}
													text={proposal.target.label}
													onOpen={openPage}
												/>
											{:else}
												<ProposalCard {proposal} />
											{/if}
										{/each}
										{#if msg.reads?.length}
											<p class="mt-1 px-1 text-[11px] text-[var(--dash-text-muted)]">
												Read: {msg.reads.map((read) => read.label).join(' · ')}
											</p>
										{/if}
										<CapabilityTrace
											record={msg.capabilityRecord ?? null}
											reads={msg.readRecords ?? null}
										/>
									</div>
								</div>
							{/if}
						{/each}
						{#if sending}
							<div class="flex justify-start">
								<div
									class="rounded-2xl rounded-bl-sm bg-[var(--dash-bg)] px-3 py-2 text-sm text-[var(--dash-text-muted)]"
								>
									{activity ?? 'Thinking…'}
								</div>
							</div>
						{/if}
					</div>
				</div>

				{#if errorMsg}
					<p class="{COLUMN} shrink-0 px-4 pb-1 text-xs text-[var(--dash-error)]">
						{errorMsg}
					</p>
				{/if}

				<!-- Input. The note under it is the AI Act Art. 50 disclosure: the
			     person is told, every time, that the other side is an AI. -->
				<div class="shrink-0 border-t border-[var(--dash-border)]">
					<div class="{COLUMN} flex items-end gap-2 px-3 pt-3 pb-1">
						<AutoGrowTextarea
							bind:value={input}
							onkeydown={onKeydown}
							onpaste={(e: ClipboardEvent) => markPasted(e.clipboardData?.getData('text/plain'))}
							ondrop={(e: DragEvent) => markPasted(e.dataTransfer?.getData('text/plain'))}
							placeholder="Ask your assistant…"
							minRows={focused ? 2 : 1}
							maxRows={focused ? 14 : 5}
							class="flex-1 rounded-lg border border-[var(--dash-border)] bg-transparent px-3 py-2 text-sm text-[var(--dash-text)] placeholder-[var(--dash-text-muted)] focus:border-transparent focus:ring-2 focus:ring-[var(--dash-primary)] focus:outline-none"
						/>
						<button
							type="button"
							onclick={() => send()}
							disabled={sending || !input.trim()}
							class="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-[var(--dash-primary)] text-white transition-colors hover:bg-[var(--dash-primary-hover)] disabled:cursor-not-allowed disabled:opacity-50"
							aria-label="Send"
						>
							<FontAwesomeIcon icon={faPaperPlane} class="h-3.5 w-3.5" />
						</button>
					</div>
					<p class="{COLUMN} px-4 pb-2 text-[11px] text-[var(--dash-text-muted)]">
						You are talking to an AI. Its answers can be wrong, so check them before you rely on
						them.
					</p>
				</div>
			{/if}
		</div>
	</aside>
{/if}

<style>
	/* Light markdown styling for assistant bubbles */
	.agent-md :global(p) {
		margin: 0 0 0.5rem;
	}
	.agent-md :global(p:last-child) {
		margin-bottom: 0;
	}
	.agent-md :global(ul),
	.agent-md :global(ol) {
		margin: 0.25rem 0 0.5rem;
		padding-left: 1.1rem;
		list-style: revert;
	}
	.agent-md :global(li) {
		margin: 0.15rem 0;
	}
	.agent-md :global(strong) {
		font-weight: 600;
	}
	.agent-md :global(a) {
		color: var(--dash-primary);
		text-decoration: underline;
	}
	.agent-md :global(code) {
		background: var(--dash-card);
		padding: 0.05rem 0.3rem;
		border-radius: 0.25rem;
		font-size: 0.85em;
	}
</style>
