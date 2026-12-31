<script lang="ts">
	import { page } from '$app/state';
	import { afterNavigate, goto } from '$app/navigation';
	import { match } from '$app/paths';
	import { tick, untrack } from 'svelte';
	import { browser } from '$app/env';
	import {
		agentChatState,
		chatCoversPage,
		chatPanel,
		isDesktopChat,
		rememberChatLayout,
		restoreChatLayout,
		type ChatMode
	} from './agent-chat-state.svelte';
	import { MIN_PANEL_WIDTH } from './agent-chat-layout';
	import AutoGrowTextarea from '#lib/components/AutoGrowTextarea.svelte';
	import { chatAbilities } from './agent-chat-abilities.svelte';
	import { chatThread } from './agent-chat-thread.svelte';
	import ChatHistory from './ChatHistory.svelte';
	import ChatMessages from './ChatMessages.svelte';
	import ChatResizeHandle from './ChatResizeHandle.svelte';
	import CopyButton from './CopyButton.svelte';
	import { FontAwesomeIcon } from '@fortawesome/svelte-fontawesome';
	import {
		faChevronLeft,
		faClockRotateLeft,
		faComments,
		faDownLeftAndUpRightToCenter,
		faPaperPlane,
		faPlus,
		faRobot,
		faUpRightAndDownLeftFromCenter,
		faXmark
	} from '@fortawesome/free-solid-svg-icons';

	// Open-state is shared so other entry points (e.g. the mobile menu) can
	// toggle the assistant; scrolls to the bottom whenever it opens. The restore
	// itself lives in agent-chat-thread.svelte.ts, with the profile it needs.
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

	// Its effects, and those of the abilities, run in the order they stand here.
	const chat = chatThread({ focused: () => focused, scrollToBottom });
	let scrollEl = $state<HTMLDivElement>();

	// Label for the "the assistant can see this page" chip. Purely cosmetic — the
	// context itself is resolved server-side from the route.
	let pageContext = $derived((page.data as { chatContext?: { label?: string } }).chatContext);

	// A page's button wants the user to type here (openAssistant).
	$effect(() => {
		if (!agentChatState.typeHere) return;
		untrack(() => {
			chat.view = 'chat';
			focusInput();
		});
	});

	const abilities = chatAbilities(chat);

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
			chat.view = 'chat';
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

	function openHistory() {
		chat.view = 'history';
		chat.loadHistory();
	}

	$effect(() => {
		if (isOpen && focused && chat.profileId) untrack(() => chat.loadHistory());
	});

	function startNewChat() {
		chat.newChat();
		focusInput();
	}

	async function pickConversation(id: number) {
		await chat.loadConversation(id);
		focusInput();
	}

	function onKeydown(e: KeyboardEvent) {
		if (e.key === 'Enter' && !e.shiftKey) {
			e.preventDefault();
			chat.send();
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
				<ChatHistory {chat} {pickConversation} />
			</div>
		{:else if desktop}
			<ChatResizeHandle {panel} {panelEl} {setWidth} />
		{/if}
		<div class="flex min-w-0 flex-1 flex-col">
			<!-- Header -->
			<div
				class="flex shrink-0 items-center justify-between border-b border-[var(--dash-border)] px-4 py-3"
			>
				<div class="flex min-w-0 items-center gap-2">
					{#if chat.view === 'history'}
						<button
							type="button"
							onclick={() => (chat.view = 'chat')}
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
					{#if chat.view === 'chat' && !focused}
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

			{#if chat.view === 'history'}
				<ChatHistory {chat} {pickConversation} />
			{:else}
				<!-- Page-awareness hint, plus the thread's id: the handle to quote when
           reporting a bad answer, and what `agent_messages.conversation_id`
           is keyed on when digging one up. Absent until the first reply,
           because until then there is no stored conversation. -->
				{#if pageContext?.label || chat.conversationId != null}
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
							{#if chat.conversationId != null}
								<span class="ml-auto shrink-0">
									<CopyButton
										text={String(chat.conversationId)}
										label="#{chat.conversationId}"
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
						<ChatMessages {chat} abilities={abilities.list} {openPage} {focusInput} />
					</div>
				</div>

				{#if chat.errorMsg}
					<p class="{COLUMN} shrink-0 px-4 pb-1 text-xs text-[var(--dash-error)]">
						{chat.errorMsg}
					</p>
				{/if}

				<!-- Input. The note under it is the AI Act Art. 50 disclosure: the
			     person is told, every time, that the other side is an AI. -->
				<div class="shrink-0 border-t border-[var(--dash-border)]">
					<div class="{COLUMN} flex items-end gap-2 px-3 pt-3 pb-1">
						<AutoGrowTextarea
							bind:value={chat.input}
							onkeydown={onKeydown}
							onpaste={(e: ClipboardEvent) =>
								chat.markPasted(e.clipboardData?.getData('text/plain'))}
							ondrop={(e: DragEvent) => chat.markPasted(e.dataTransfer?.getData('text/plain'))}
							placeholder="Ask your assistant…"
							aria-label="Message to your assistant"
							minRows={focused ? 2 : 1}
							maxRows={focused ? 14 : 5}
							class="flex-1 rounded-lg border border-[var(--dash-border)] bg-transparent px-3 py-2 text-sm text-[var(--dash-text)] placeholder-[var(--dash-text-muted)] focus:border-transparent focus:ring-2 focus:ring-[var(--dash-primary)] focus:outline-none"
						/>
						<button
							type="button"
							onclick={() => chat.send()}
							disabled={chat.sending || !chat.input.trim()}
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
