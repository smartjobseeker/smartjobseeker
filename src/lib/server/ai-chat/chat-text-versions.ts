/**
 * Adding the versions a chat turn wrote to the text open on the page.
 *
 * A change to a record waits on a card because it replaces something. A version
 * replaces nothing: it joins the text's timeline, where on a letter or an answer
 * that says something already it waits for "Use", and the user picks the one they
 * use. That is why a connected app's versions are added without a click too.
 * So this asks no gate, only what `executeCapability` asks of every write, and
 * runs beside `direct-log.ts` once the turn's proposals are stored.
 *
 * `disposition = 'version'`, and not 'direct', keeps these out of the hourly
 * ceiling on direct writes (mcp/burst.ts). That ceiling is there for an agent
 * in a loop, and a version here takes a message from the user every time; an
 * afternoon of polishing one letter would otherwise use up the entries the
 * assistant may log.
 */
import { eq } from 'drizzle-orm';
import { dbDirect as db } from '#lib/server/db/index.ts';
import { agent_message_proposals, capability_edits } from '#lib/server/db/schema.ts';
import { setTextThread, summarizeTextVersions } from '#lib/server/texts/profile-texts.ts';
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

		// A text whose first version came from the chat gets a thread, as its own
		// editor's first draft gives it. Without one that editor, where it is used,
		// takes "make it shorter" for a request to start.
		await setTextThread(kind, p.target.id, turn.aiChatId, { onlyIfNone: true });
		const appliedAt = new Date();
		// Numbered as the page numbers it: every version with a text counts.
		const trail = (await summarizeTextVersions(kind, [p.target.id])).get(p.target.id);
		const version = result.created?.version;
		const createdRow = version && trail ? { id: version, label: `Version ${trail.count}` } : null;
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
