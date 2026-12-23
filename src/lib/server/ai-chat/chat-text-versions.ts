/**
 * Adding the versions a chat turn wrote to the text open on the page.
 *
 * A change to a record waits on a card because it replaces something. A version
 * replaces nothing: it joins the text's timeline and the user picks the one they
 * use, which is why a connected app's versions are added without a click too.
 * So this asks no gate, only what `executeCapability` asks of every write, and
 * runs beside `direct-log.ts` once the turn's proposals are stored.
 *
 * `disposition = 'version'`, and not 'direct', keeps these out of the hourly
 * ceiling on direct writes (mcp/burst.ts). That ceiling is there for an agent
 * in a loop, and a version here takes a message from the user every time; an
 * afternoon of polishing one letter would otherwise use up the entries the
 * assistant may log.
 */
import { and, eq, isNull } from 'drizzle-orm';
import { dbDirect as db } from '#lib/server/db/index.ts';
import {
	agent_message_proposals,
	application_letters,
	application_questions,
	capability_edits
} from '#lib/server/db/schema.ts';
import { summarizeTextVersions, type TextKind } from '#lib/server/texts/profile-texts.ts';
import { isAssistantRequest } from '#lib/texts/assistant-requests.ts';
import { type CapabilityActor, executeCapability } from './capabilities';
import type { DirectLogOutcome, TurnProposal } from './direct-log';
import {
	isTextCapability,
	kindForTextCapability,
	textFieldNames
} from './text-version-capabilities';

export interface TextVersionTurn {
	actor: CapabilityActor;
	/** The user's message, which the timeline shows as the version's request. */
	message: string;
	/** The turn's first `ai_chats` row. */
	aiChatId: number;
	proposals: (TurnProposal & { rationale: string })[];
}

/**
 * Give a text whose first version came from the chat a thread, as its own
 * editor's first draft does. Without one the page's message field takes it for
 * a text nobody has started, and answers "make it shorter" with a new draft.
 */
async function startThread(kind: TextKind, id: number, aiChatId: number): Promise<void> {
	if (kind !== 'letter' && kind !== 'question') return;
	const table = kind === 'letter' ? application_letters : application_questions;
	await db
		.update(table)
		.set({ ai_chat_id: aiChatId })
		.where(and(eq(table.id, id), isNull(table.ai_chat_id)));
}

/** Write each version of the turn. A refused one is left a card, as in direct-log.ts. */
export async function writeTextVersions(
	turn: TextVersionTurn
): Promise<Map<number, DirectLogOutcome>> {
	const outcomes = new Map<number, DirectLogOutcome>();
	// A button on the page sends a message the user did not type, and the
	// timeline shows a request as theirs, to edit and send again.
	const request = isAssistantRequest(turn.message) ? null : turn.message;

	for (const p of turn.proposals) {
		if (!isTextCapability(p.capability)) continue;
		const kind = kindForTextCapability(p.capability);
		const result = await executeCapability(
			p.capability,
			p.target,
			turn.actor,
			{ ...p.fields, [textFieldNames(kind).note]: p.rationale },
			'chat',
			{ turn: { request, aiChatId: turn.aiChatId } }
		);
		if (!result.ok) {
			console.warn(`[chat-text-versions] proposal ${p.id} not written: ${result.error}`);
			outcomes.set(p.id, { disposition: 'refused' });
			await db
				.update(agent_message_proposals)
				.set({ disposition: 'refused' })
				.where(eq(agent_message_proposals.id, p.id));
			continue;
		}

		await startThread(kind, p.target.id, turn.aiChatId);
		const appliedAt = new Date();
		const trail = (await summarizeTextVersions(kind, [p.target.id])).get(p.target.id);
		const createdRow = trail ? { id: trail.latest.id, label: `Version ${trail.count}` } : null;
		await db
			.update(agent_message_proposals)
			.set({
				applied_at: appliedAt,
				previous: result.previous,
				created_row: createdRow,
				disposition: 'version'
			})
			.where(eq(agent_message_proposals.id, p.id));
		if (result.editId) {
			await db
				.update(capability_edits)
				.set({ proposal_id: p.id })
				.where(eq(capability_edits.id, result.editId));
		}
		outcomes.set(p.id, {
			disposition: 'version',
			written: { appliedAt, createdRow, editId: result.editId }
		});
	}
	return outcomes;
}
