import { readsForPanel } from '../../agent-turn';
import type { RetrievalRecord } from '#lib/server/documents/retrieval-record.ts';
import { json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { dbDirect as db } from '#lib/server/db/index.ts';
import { and, asc, eq, inArray, isNotNull } from 'drizzle-orm';
import {
	agent_conversations,
	agent_message_proposals,
	agent_messages,
	ai_chats,
	capability_edits
} from '#lib/server/db/schema.ts';
import { requireAuth } from '#lib/server/utils/api-helpers.ts';
import {
	CAPABILITIES,
	type Capability,
	describeProposalChanges
} from '#lib/server/ai-chat/capabilities.ts';
import { requireConversationProfile } from '../../scope';
import { summarizeProposal } from '#lib/server/ai-chat/proposal-summary.ts';
import { versionReceipt } from '#lib/server/ai-chat/agent/proposals.ts';

/**
 * GET /api/ai/agent/conversations/:id — full transcript for resuming a thread.
 *
 * Scoped to the profile as well as the user (see ../scope.ts). That is what
 * makes the client's stored pointer self-healing across a profile switch: the
 * thread 404s, and the 404 path already drops the pointer and starts fresh.
 */
export const GET: RequestHandler = async ({ locals, params, url }) => {
	const user = requireAuth(locals);
	const profileId = await requireConversationProfile(url, user.id);
	const id = parseInt(params.id ?? '', 10);
	if (Number.isNaN(id)) {
		return json(
			{ success: false, message: 'Invalid conversation id.' },
			{
				status: 400
			}
		);
	}

	const [conversation] = await db
		.select({ id: agent_conversations.id, title: agent_conversations.title })
		.from(agent_conversations)
		.where(
			and(
				eq(agent_conversations.id, id),
				eq(agent_conversations.user_id, user.id),
				eq(agent_conversations.profile_id, profileId)
			)
		)
		.limit(1);

	if (!conversation) {
		return json(
			{ success: false, message: 'Conversation not found.' },
			{
				status: 404
			}
		);
	}

	// Joined to the ai_chats row each assistant turn came from, for the
	// capability record it carries. Staff-gated below, not here: one query is
	// cheaper than two code paths, and the column is a few hundred bytes.
	const rows = await db
		.select({
			id: agent_messages.id,
			role: agent_messages.role,
			content: agent_messages.content,
			capabilities: ai_chats.capabilities,
			retrieval: ai_chats.retrieval
		})
		.from(agent_messages)
		.leftJoin(ai_chats, eq(agent_messages.ai_chat_id, ai_chats.id))
		.where(eq(agent_messages.conversation_id, id))
		.orderBy(asc(agent_messages.id));

	// Every proposal in the thread in one query, then grouped — rather than one
	// query per message, which on a long thread is most of the transcript.
	const proposalRows =
		rows.length > 0
			? await db
					.select()
					.from(agent_message_proposals)
					.where(
						inArray(
							agent_message_proposals.message_id,
							rows.map((m) => m.id)
						)
					)
					.orderBy(asc(agent_message_proposals.id))
			: [];

	const byMessage = new Map<number, typeof proposalRows>();
	for (const p of proposalRows) {
		const list = byMessage.get(p.message_id) ?? [];
		list.push(p);
		byMessage.set(p.message_id, list);
	}

	// Which applied ones were taken back since, from a receipt's Undo or the
	// changes feed, so a resumed thread shows "Undone" rather than a receipt
	// offering to undo something that is already gone.
	const appliedIds = proposalRows.filter((p) => p.applied_at).map((p) => p.id);
	const undone = new Map<number, Date>(
		appliedIds.length > 0
			? (
					await db
						.select({ proposal: capability_edits.proposal_id, at: capability_edits.reverted_at })
						.from(capability_edits)
						.where(
							and(
								inArray(capability_edits.proposal_id, appliedIds),
								isNotNull(capability_edits.reverted_at)
							)
						)
				).map((row) => [row.proposal as number, row.at as Date])
			: []
	);

	// A PENDING proposal is rebuilt against the row's *current* values, not the
	// ones captured when it was proposed: a thread resumes up to 12h later, by
	// which time the user may well have made the change by hand, and showing the
	// stale "from" would invite them to re-apply an edit already in place.
	//
	// An APPLIED one is the opposite — its "from" is history and re-reading would
	// return the value it wrote. That case used to fall through to `{}`, so every
	// applied field rendered as "— → value" and claimed to have been empty
	// beforehand; a salary corrected from 75000 to 55000 read back as
	// "— → 55,000". It now uses the before-image stored at apply time. Rows from
	// before that column keep the old behaviour rather than inventing a history.
	// The same actor shape the apply route builds, because `current` reads the
	// row against it — a transcript must not render a profile row to whoever
	// asks for the conversation.
	const actor = {
		profileId,
		isStaff:
			!!(user as { is_staff?: boolean }).is_staff || !!(user as { is_admin?: boolean }).is_admin
	};

	const messages = await Promise.all(
		rows.map(async (m) => {
			const mine = byMessage.get(m.id) ?? [];
			const proposals = await Promise.all(
				mine.map(async (p) => {
					const capability = p.capability as Capability;
					const def = CAPABILITIES[capability];
					const current = !def
						? {}
						: p.applied_at
							? (p.previous ?? {})
							: await def.current(p.target, actor).catch(() => ({}));
					const changes = def ? describeProposalChanges(capability, p.fields, current) : [];
					return {
						id: p.id,
						capability,
						title: def?.title ?? capability,
						rationale: p.rationale,
						target: p.target,
						changes,
						// The same edit as prose, for anything that isn't the card — see
						// proposal-summary.ts.
						summary: def
							? summarizeProposal({
									title: def.title,
									target: p.target,
									changes,
									rationale: p.rationale,
									applied: !!p.applied_at
								})
							: '',
						applied_at: p.applied_at?.toISOString() ?? null,
						// `direct` when the gate wrote it without a click (a receipt, not
						// a card), else the reason it stayed a card, or null.
						disposition: p.disposition,
						// A text's new version, shown as a receipt with a link to it.
						version: versionReceipt(p),
						undone_at: undone.get(p.id)?.toISOString() ?? null
					};
				})
			);
			return {
				id: m.id,
				role: m.role,
				content: m.content,
				proposals,
				// What the turn read, for the line under the reply (the agent's turns
				// only; an earlier turn read nothing and shows nothing).
				reads: readsForPanel((m.retrieval as RetrievalRecord | null)?.reads),
				// Why this turn could propose what it did, and its reads in full. Staff only.
				...(actor.isStaff && m.capabilities ? { capabilityRecord: m.capabilities } : {}),
				...(actor.isStaff && (m.retrieval as RetrievalRecord | null)?.reads
					? { readRecords: (m.retrieval as RetrievalRecord).reads }
					: {})
			};
		})
	);

	return json({ success: true, conversation, messages });
};

/**
 * DELETE /api/ai/agent/conversations/:id — remove a thread (messages cascade).
 *
 * User-scoped only, deliberately unlike the GET above. Scoping a read stops the
 * user being shown a thread they cannot resume; scoping a delete would only
 * stop them discarding their own, and a thread that has become invisible in
 * every list is the one case where they most plainly should be able to.
 */
export const DELETE: RequestHandler = async ({ locals, params }) => {
	const user = requireAuth(locals);
	const id = parseInt(params.id ?? '', 10);
	if (Number.isNaN(id)) {
		return json(
			{ success: false, message: 'Invalid conversation id.' },
			{
				status: 400
			}
		);
	}

	const deleted = await db
		.delete(agent_conversations)
		.where(and(eq(agent_conversations.id, id), eq(agent_conversations.user_id, user.id)))
		.returning({ id: agent_conversations.id });

	if (deleted.length === 0) {
		return json(
			{ success: false, message: 'Conversation not found.' },
			{
				status: 404
			}
		);
	}

	return json({ success: true });
};
