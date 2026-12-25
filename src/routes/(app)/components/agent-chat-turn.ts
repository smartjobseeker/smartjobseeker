/**
 * One turn of the assistant's chat: the messages it leaves, and the reply as the
 * server sends it, in one piece or step by step.
 */
import type { Proposal } from './ProposalCard.svelte';
import type { CapabilityRecord } from '#lib/server/ai-chat/capability-record.ts';
import type { ReadRecord } from '#lib/server/documents/retrieval-record.ts';
import type { TurnEvent, TurnNode } from '#lib/server/ai-chat/agent/events.ts';

/** A card, or, with `version`, a text's new version that is on its page already. */
export type ChatProposal = Proposal & { version?: { label: string; path: string } | null };
export type ChatMessage = {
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
export type ReplyPayload = {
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

const STEP_LABELS: Record<TurnNode, string> = {
	prepare: 'Reading the page…',
	agent: 'Thinking…',
	tools: 'Looking things up…',
	finish: 'Writing it down…'
};

/**
 * The agent's turn as the server streams it: one event per `data:` line,
 * the steps and the tool calls as they happen, then the reply or the error
 * as the last one. Read with fetch rather than EventSource, which cannot
 * POST. What comes back is the payload the JSON branch answers with, or
 * the failure it would have answered with.
 */
export async function readTurnStream(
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
