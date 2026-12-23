import { browser } from '$app/env';
import { DEFAULT_PANEL_WIDTH, panelLayout } from './agent-chat-layout';

/**
 * Where the assistant sits on a desktop window. `side` is for working on a
 * page with it: a panel beside a page that stays usable. `focus` is for the
 * conversation itself: it takes the page's place, with the past chats listed
 * next to it. Below 1024px there is only one way, the whole screen.
 */
export type ChatMode = 'side' | 'focus';

/**
 * Shared state of the personal AI assistant: entry points outside AgentChat
 * open it (the mobile menu), and the layout makes room for it.
 */
export const agentChatState = $state({
	open: false,
	mode: 'side' as ChatMode,
	/** The width asked for. What fits is `chatPanel().width`. */
	width: DEFAULT_PANEL_WIDTH,
	/** A message a page wants sent, until AgentChat takes it. See `askAssistant`. */
	asked: null as string | null,
	/** Goes up when a page wants the user typing in the chat. See `openAssistant`. */
	typeHere: 0,
	/** Kept by AgentChat; undefined on the server, where the chat is closed. */
	windowWidth: undefined as number | undefined
});

const DESKTOP = 1024;

export function isDesktopChat(): boolean {
	return (agentChatState.windowWidth ?? 0) >= DESKTOP;
}

export function chatPanel() {
	return panelLayout(agentChatState.windowWidth ?? DESKTOP, agentChatState.width);
}

/** Whether the chat is where the page would be, so the page need not show. */
export function chatCoversPage(): boolean {
	return agentChatState.open && (!isDesktopChat() || agentChatState.mode === 'focus');
}

/** How much of the window's right side the side panel takes, 0 when it isn't there. */
export function chatPanelWidth(): number {
	return agentChatState.open && !chatCoversPage() ? chatPanel().width : 0;
}

/** How far the page moves over for it: nothing when the panel lies on top. */
export function chatPageInset(): number {
	return chatPanel().pushes ? chatPanelWidth() : 0;
}

/**
 * Ask the assistant from a button on a page: the chat opens beside that page
 * and sends the message as the user. What it does shows on the page, so on a
 * desktop it never opens over it.
 */
export function askAssistant(message: string) {
	if (isDesktopChat()) agentChatState.mode = 'side';
	agentChatState.open = true;
	agentChatState.asked = message;
}

/** Open the chat beside the page, ready to type, for a request in the user's own words. */
export function openAssistant() {
	if (isDesktopChat()) agentChatState.mode = 'side';
	agentChatState.open = true;
	agentChatState.typeHere++;
}

const LAYOUT_KEY = 'sjs:agentChat:layout';

/** Keep the mode and width for next time, in this browser. */
export function rememberChatLayout() {
	if (!browser) return;
	const { mode, width } = agentChatState;
	localStorage.setItem(LAYOUT_KEY, JSON.stringify({ mode, width }));
}

export function restoreChatLayout() {
	if (!browser) return;
	try {
		const stored = JSON.parse(localStorage.getItem(LAYOUT_KEY) ?? 'null');
		if (stored?.mode === 'side' || stored?.mode === 'focus') agentChatState.mode = stored.mode;
		if (Number.isFinite(stored?.width)) agentChatState.width = stored.width;
	} catch {
		// Something else wrote there: the defaults stand.
	}
}
