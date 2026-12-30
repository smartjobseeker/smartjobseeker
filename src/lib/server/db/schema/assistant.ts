/**
 * Prompts and generations, conversations with the agent, and the changes it asked for.
 */
import {
	boolean,
	foreignKey,
	index,
	integer,
	json,
	jsonb,
	pgTable,
	serial,
	text,
	timestamp,
	unique,
	uniqueIndex,
	uuid,
	varchar
} from 'drizzle-orm/pg-core';
import { sql } from 'drizzle-orm';
import { profiles } from './profile';
import { users } from './accounts';

export const ai_prompts = pgTable(
	'ai_prompts',
	{
		id: uuid().primaryKey().notNull(),
		sort: integer(),
		date_created: timestamp({ precision: 6, withTimezone: true, mode: 'date' }).default(
			sql`CURRENT_TIMESTAMP`
		),
		date_updated: timestamp({ precision: 6, withTimezone: true, mode: 'date' }),
		name: varchar({ length: 255 }),
		status: varchar({ length: 255 }).default('draft'),
		description: text(),
		system_prompt: text(),
		messages: json()
	},
	(table) => [
		index().using('btree', table.name.asc().nullsLast()),
		uniqueIndex('ai_prompts_name_unique').using('btree', table.name.asc().nullsLast())
	]
);

export const ai_chats = pgTable(
	'ai_chats',
	{
		id: serial().primaryKey().notNull(),
		date_created: timestamp({ precision: 6, withTimezone: true, mode: 'date' }),
		date_updated: timestamp({ precision: 6, withTimezone: true, mode: 'date' }),
		profile_id: integer().notNull(),
		system_prompt: text().notNull(),
		user_prompt: text().notNull(),
		full_prompt: text(),
		response: text(),
		context: json(),
		/**
		 * What retrieval actually put in front of the model for this call: the
		 * projects, stories and past application texts it cited, the ranker and
		 * score behind each, and the sources that were requested and dropped or
		 * came back empty. See documents/retrieval-record.ts.
		 *
		 * A separate column from `context` (which holds the same evidence as
		 * rendered prose, among everything else) precisely so it OUTLIVES it:
		 * ai-chats/retention.ts nulls `full_prompt` and `context` on old rows
		 * because together they are ~45 kB of a 47 kB row, and this is a few
		 * hundred bytes answering the questions that get asked afterwards.
		 */
		retrieval: json(),
		/**
		 * What the assistant was allowed to propose on this turn, and what it
		 * nearly was: every capability resolved, which tier it came from, and
		 * whether it survived the 22k block budget. Null on every row that is not
		 * an agent-chat turn — the four editors propose nothing.
		 *
		 * Exempt from the retention pass for the same reason as `retrieval`: a few
		 * hundred bytes answering "why did it not offer to fix that", which is
		 * asked long after the prompt stops being worth keeping. See
		 * ai-chat/capability-record.ts.
		 */
		capabilities: json(),
		followup_to: integer(),
		/**
		 * The first call of a turn that made several (ai-chat/agent): this row
		 * is one of its later rounds. Null on the first row and on every
		 * single-call generation, so `parent_id IS NULL` counts turns and the
		 * rest counts the extra calls per turn (planning/ASSISTANT-AGENT.md
		 * § Records and tracing). Each row prices its own call.
		 */
		parent_id: integer(),
		error: text(),
		/**
		 * The key in prompt-templates.ts this call rendered, and
		 * `promptFingerprint` of that template as it stood when the call ran.
		 *
		 * Null on rows written before 2026-09-24. Those can only be matched to a
		 * template by their stored text, which is what /admin/costs did for every
		 * row: any edit to a template broke the match for its older rows. The
		 * fingerprint says which version of the template ran, so a row can be
		 * matched to the smoke run or golden run that tested it (planning/
		 * LANGFUSE.md, change 1).
		 */
		prompt_key: varchar({ length: 255 }),
		prompt_fingerprint: varchar({ length: 16 }),
		provider: varchar({ length: 255 }),
		model: varchar({ length: 255 }),
		request_type: varchar({ length: 255 }),
		input_tokens: integer(),
		output_tokens: integer(),
		total_tokens: integer(),
		/**
		 * The part of `input_tokens` the provider served from a cached prefix — a
		 * subset of it, not an addition. Null on rows written before this existed,
		 * and on providers that report nothing.
		 *
		 * Here rather than only in the charge metadata because it is the number that
		 * decides whether prompt caching is worth engineering: Gemini 2.5 caches
		 * implicitly, so this can be non-zero without anyone having built anything,
		 * and until it was recorded a cached turn and an uncached one looked
		 * identical.
		 */
		cached_input_tokens: integer(),
		/**
		 * Thinking billed at the output rate and NOT counted in `output_tokens`
		 * (TokenUsage.reasoningTokens): an addition, unlike `cached_input_tokens`.
		 * Gemini 2.5's thoughts, which were counted nowhere before 2026-09-24.
		 * `total_tokens` includes them on every row that records this, because
		 * credits are charged on everything a call spends; on older rows it is
		 * input plus output only. See TokenUsage.totalTokens.
		 */
		reasoning_tokens: integer(),
		/**
		 * Wall time of the model call in milliseconds, retries and any fallback
		 * included, and a few for a response-cache hit. Recorded on failures too.
		 * `date_created` is stamped before the call and `date_updated` is never
		 * set, so until this existed there was no latency anywhere.
		 */
		duration_ms: integer(),
		credits_charged: integer(),
		/**
		 * The Langfuse trace the row was made in, when that trace was recorded: its
		 * own, seeded from the row's id (aiChatTraceSeed), or the unit of work it
		 * was a step of, such as a match or a job import, which a seed cannot
		 * find. Null with telemetry off, for a trace the sampler dropped, and on
		 * rows from before 2026-09-26. /admin/ai-chats links to it.
		 */
		trace_id: varchar({ length: 32 }),
		/**
		 * The Langfuse generation that wrote `response`, in that trace. What an
		 * applicant does with the answer is scored on it (monitoring/
		 * product-scores.ts), which is what lets Langfuse add those scores up by
		 * the prompt version the generation ran. Null wherever `trace_id` is.
		 */
		observation_id: varchar({ length: 16 })
	},
	(table) => [
		index('ai_chats_profile_id_idx').on(table.profile_id),
		index('ai_chats_followup_to_idx').on(table.followup_to),
		index('ai_chats_parent_id_idx').on(table.parent_id),
		index('ai_chats_request_type_idx').on(table.request_type),
		index('ai_chats_date_created_idx').on(table.date_created),
		foreignKey({
			columns: [table.followup_to],
			foreignColumns: [table.id],
			name: 'ai_chats_followup_to_foreign'
		}).onDelete('set null'),
		foreignKey({
			columns: [table.parent_id],
			foreignColumns: [table.id],
			name: 'ai_chats_parent_id_foreign'
		}).onDelete('set null'),
		foreignKey({
			columns: [table.profile_id],
			foreignColumns: [profiles.id],
			name: 'ai_chats_profile_foreign'
		}).onDelete('cascade')
	]
);

/**
 * "A generation is currently running for this entity." A row exists only while
 * an LLM generation/followup is in flight (inserted when it starts, deleted in a
 * finally when it ends), so an editor reloaded mid-generation can show a
 * resumable "AI is working…" state instead of losing the spinner. Keyed by
 * (entity_type, entity_id) — entity_type is "story" | "letter" | "question".
 * `started_at` bounds a crashed generation via a staleness TTL (see
 * ai-generation-status.ts); the row is not a foreign key so it can't wedge
 * deletes and works for any future AI surface.
 */
export const ai_generations = pgTable(
	'ai_generations',
	{
		id: serial().primaryKey().notNull(),
		entity_type: varchar({ length: 50 }).notNull(),
		entity_id: integer().notNull(),
		mode: varchar({ length: 50 }),
		started_at: timestamp({ withTimezone: true, mode: 'date' }).defaultNow().notNull()
	},
	(table) => [uniqueIndex('ai_generations_entity_unique').on(table.entity_type, table.entity_id)]
);

/**
 * A personal-assistant chat thread, belonging to a user AND a profile.
 *
 * It used to be scoped to the user alone, on the theory that a thread should
 * survive a profile switch — `profile_id` was written on every row and read by
 * nothing. That theory doesn't hold: every turn is answered from the active
 * profile's material and each message records the profile it was sent under, so
 * a thread carried across a switch is one whose second half is about a
 * different applicant, with nothing in the transcript marking where. The pair
 * is now the identity, and the endpoints match on both.
 */
export const agent_conversations = pgTable(
	'agent_conversations',
	{
		id: serial().primaryKey().notNull(),
		user_id: text().notNull(),
		profile_id: integer().notNull(),
		title: varchar({ length: 255 }),
		date_created: timestamp({ withTimezone: true, mode: 'date' })
			.default(sql`CURRENT_TIMESTAMP`)
			.notNull(),
		last_message_at: timestamp({ withTimezone: true, mode: 'date' })
			.default(sql`CURRENT_TIMESTAMP`)
			.notNull()
	},
	(table) => [
		// Covers the history list exactly: filter on (user, profile), take the most
		// recent 100 by last_message_at. Replaces a user_id-only index, which this
		// one's leftmost prefix already serves — nothing queries this table by user
		// alone, and the two remaining lookups go through the primary key.
		index('agent_conversations_user_profile_idx').using(
			'btree',
			table.user_id.asc().nullsLast(),
			table.profile_id.asc().nullsLast(),
			table.last_message_at.desc().nullsFirst()
		),
		foreignKey({
			columns: [table.user_id],
			foreignColumns: [users.id],
			name: 'agent_conversations_user_foreign'
		}).onDelete('cascade'),
		// Cascade, like the 30-odd other profile-owned tables and like user_id above.
		// Without it `profile_id NOT NULL` would be only half true: deleting a
		// profile (the settings page does) would leave threads pointing at a row that
		// no longer exists, unlistable by the query above and reachable by nothing.
		foreignKey({
			columns: [table.profile_id],
			foreignColumns: [profiles.id],
			name: 'agent_conversations_profile_foreign'
		}).onDelete('cascade')
	]
);

export const agent_messages = pgTable(
	'agent_messages',
	{
		id: serial().primaryKey().notNull(),
		conversation_id: integer().notNull(),
		role: varchar({ length: 16 }).notNull(),
		content: text().notNull(),
		// The profile this turn was sent under (assistant personalization context).
		profile_id: integer(),
		// Links an assistant turn to its ai_chats audit row for token/credit accounting.
		ai_chat_id: integer(),
		date_created: timestamp({ withTimezone: true, mode: 'date' })
			.default(sql`CURRENT_TIMESTAMP`)
			.notNull()
	},
	(table) => [
		index('agent_messages_ai_chat_id_idx').on(table.ai_chat_id),
		index('agent_messages_conversation_idx').using(
			'btree',
			table.conversation_id.asc().nullsLast()
		),
		foreignKey({
			columns: [table.conversation_id],
			foreignColumns: [agent_conversations.id],
			name: 'agent_messages_conversation_foreign'
		}).onDelete('cascade'),
		foreignKey({
			columns: [table.ai_chat_id],
			foreignColumns: [ai_chats.id],
			name: 'agent_messages_ai_chat_foreign'
		}).onDelete('set null')
	]
);

/**
 * Edits an assistant turn proposed, each pending its own decision — see
 * ai-chat/capabilities.ts.
 *
 * A row per proposal rather than a column on the turn, because one message can
 * propose several: asked to fix a salary *and* rewrite a description, the
 * assistant answers with one entry per capability, and each becomes its own
 * card with its own Apply button. That is the whole reason this is a table —
 * `applied_at` has to be per proposal, or accepting the salary fix would mark
 * the rewrite accepted too.
 *
 * `fields` and `rationale` are the model's, so both are re-validated and
 * re-authorized at apply time. Nothing here is trusted on the way back out.
 */
export const agent_message_proposals = pgTable(
	'agent_message_proposals',
	{
		id: serial().primaryKey().notNull(),
		message_id: integer().notNull(),
		/** A key of CAPABILITIES. Text, not an enum: the registry is the authority. */
		capability: varchar({ length: 64 }).notNull(),
		rationale: text().notNull().default(''),
		fields: jsonb().$type<Record<string, unknown>>().notNull(),
		/**
		 * What the fields above held before — captured when the proposal was made,
		 * and rewritten at apply time with what the write actually replaced.
		 *
		 * Two things depend on it. An applied proposal had no readable history: the
		 * transcript only re-reads current values for PENDING ones, so an applied
		 * change rendered against `{}` and every field claimed to have been empty
		 * before — a salary corrected from 75000 to 55000 read back as "— → 55,000".
		 *
		 * And nothing a capability writes is reversible. `applyJobFields` keeps no
		 * audit trail and only profiles, letters, questions, stories and cheat sheets
		 * have version tables, so a rewritten job description used to be gone. This
		 * is the before-image that makes an undo possible at all.
		 *
		 * Null on rows written before this column existed; those keep the old
		 * behaviour rather than inventing a history for themselves.
		 */
		previous: jsonb().$type<Record<string, unknown>>(),
		target: jsonb().$type<{ id: number; label: string; path?: string }>().notNull(),
		/**
		 * The row an accepted `add_*` created, written at apply time.
		 *
		 * `target` cannot say it. An add is addressed to the profile — or to the
		 * application an entry is filed under — because when the proposal is made
		 * there is no row yet, so what a card records as its target is the list
		 * that grew rather than the thing that appeared.
		 *
		 * That absence is what let one project be added twice. A later turn is
		 * replayed to the model as its own prose and nothing else, so an assistant
		 * that had proposed a project, watched it accepted, and was then handed the
		 * user's rewrite of it had no way to know its draft had become a row: it
		 * proposed the add again, and the second card produced a duplicate. This is
		 * the id that makes "you added that already — correct it, at this id"
		 * something the transcript can state instead of something to infer from a
		 * name in a list.
		 *
		 * Null for every edit, and for an add nobody accepted — both mean no row
		 * came out of this proposal, which is the same answer for two reasons the
		 * reader can tell apart with `applied_at`.
		 */
		created_row: jsonb().$type<{ id: number; label: string }>(),
		applied_at: timestamp({ withTimezone: true, mode: 'date' }),
		/**
		 * What the direct-write gate made of this proposal, when it was asked
		 * (`ai-chat/direct-log.ts`): `direct` when it was written without a click,
		 * otherwise why it stayed a card — the rule that said so, `unmarked` for a
		 * turn that came without the client's paste marks, `refused` for one the
		 * gate passed and the write then turned down. `version` is a text's new
		 * version, added without a click and without asking the gate
		 * (`ai-chat/chat-text-versions.ts`).
		 *
		 * One column rather than a boolean, because the trial this exists for is
		 * measured by which rule cost which click, and a card that says only
		 * "not direct" cannot be told apart from a card for any other reason.
		 * Null when the gate never ran: the flag was off, or the capability is not
		 * one it can wave through.
		 */
		disposition: varchar({ length: 32 }),
		date_created: timestamp({ withTimezone: true, mode: 'date' })
			.default(sql`CURRENT_TIMESTAMP`)
			.notNull()
	},
	(table) => [
		// Every read is "the proposals for these messages" — the transcript endpoint
		// fetches them for a whole thread at once.
		index('agent_message_proposals_message_idx').on(table.message_id),
		foreignKey({
			columns: [table.message_id],
			foreignColumns: [agent_messages.id],
			name: 'agent_message_proposals_message_foreign'
		}).onDelete('cascade')
	]
);

/**
 * Every write the capability registry has made, whoever made it.
 *
 * ## Why it is not a column on the proposal
 *
 * `agent_message_proposals` already carries a `previous`, and promoting it here
 * was the original sketch. It cannot be promoted, because the two have
 * different *lifetimes*: proposals cascade from `agent_messages`, which cascade
 * from a conversation, and conversations get pruned. A record of what was
 * changed that disappears when the chat it was requested in is deleted is not a
 * record. So the proposal keeps its own before-image for the card it renders,
 * and this table keeps one for the change itself.
 *
 * They also answer different questions. A proposal exists whether or not anyone
 * accepted it; a row here exists only because something was written.
 *
 * ## Why it exists at all
 *
 * Nothing a capability writes is otherwise recoverable — `applyJobFields` keeps
 * no audit trail, and only profiles, letters, questions, stories and cheat
 * sheets have version tables — so a rewritten summary used to be simply gone.
 * And the chat is about to stop being the only writer: an MCP server calls
 * `executeCapability` with nobody watching, which is the case
 * `docs/PROMPT-INJECTION.md` rates on the assumption that a human clicks Apply.
 * Being able to say what changed, when, and through which surface is what makes
 * that reviewable after the fact.
 */
export const capability_edits = pgTable(
	'capability_edits',
	{
		id: serial().primaryKey().notNull(),
		/**
		 * Whose feed this appears in. The profile rather than the user because
		 * that is what a capability authorizes against — `CapabilityActor` is a
		 * profile and a staff flag — and every capability's target is reachable
		 * from one.
		 */
		profile_id: integer().notNull(),
		/**
		 * Which surface made it: `chat`, `mcp` or `ui`.
		 *
		 * Text rather than an enum, for the reason `capability` is text: the code
		 * is the authority, and a migration to add a surface is a migration to
		 * write nothing. `ui` is a person's own edit, recorded by the write layer
		 * rather than the registry (`profile/change-log.ts`).
		 */
		source: varchar({ length: 16 }).notNull(),
		/** A key of CAPABILITIES. Text, not an enum: the registry is the authority. */
		capability: varchar({ length: 64 }).notNull(),
		/**
		 * The `CapabilityTarget` as it was when the write landed, stored whole.
		 *
		 * Typed as the two fields every target has plus the two some carry, rather
		 * than as the pair alone. What goes in is whatever the resolver built, and
		 * `path` is the row's own page — which is what the changes feed links to,
		 * and what a type naming only `id` and `label` hid from the reader that
		 * wanted it. No migration: the column was always jsonb and always held
		 * this.
		 *
		 * `restored` marks an older version put back (`recordRestore` in
		 * `profile/change-log.ts`).
		 */
		target: jsonb()
			.$type<{
				id: number;
				label: string;
				match?: string;
				path?: string;
				restored?: boolean;
				saved?: boolean;
			}>()
			.notNull(),
		/** What was written. */
		fields: jsonb().$type<Record<string, unknown>>().notNull(),
		/**
		 * What it replaced — the before-image, read inside the same call that did
		 * the write. This is the whole of what an undo has to work from.
		 *
		 * Usually the old values of the fields above, one for one. A capability
		 * whose write is not a field patch says otherwise through `beforeImage`:
		 * `hide_*` carries no fields and records the document tags it overwrote.
		 */
		previous: jsonb().$type<Record<string, unknown>>().notNull(),
		/** Set when the change was undone, so the feed can say so without deleting the record. */
		reverted_at: timestamp({ withTimezone: true, mode: 'date' }),
		/**
		 * The assistant's proposal this change applied, when it applied one. So an
		 * Undo knows which answer it took back, and is scored against it.
		 */
		proposal_id: integer(),
		date_created: timestamp({ withTimezone: true, mode: 'date' })
			.default(sql`CURRENT_TIMESTAMP`)
			.notNull(),
		/**
		 * When a later save of the same editing session last joined this row
		 * (`profile/change-log.ts`). Null for a change made in one write.
		 */
		date_updated: timestamp({ withTimezone: true, mode: 'date' })
	},
	(table) => [
		// The only read: this profile's changes, newest first.
		index('capability_edits_profile_idx').on(table.profile_id, table.date_created),
		index('capability_edits_proposal_idx').on(table.proposal_id),
		foreignKey({
			columns: [table.profile_id],
			foreignColumns: [profiles.id],
			name: 'capability_edits_profile_foreign'
		}).onDelete('cascade'),
		foreignKey({
			columns: [table.proposal_id],
			foreignColumns: [agent_message_proposals.id],
			name: 'capability_edits_proposal_foreign'
		}).onDelete('set null')
	]
);

/**
 * What the applicant has told the assistant to keep to, across the whole
 * profile: "no defence work", "never open a letter with 'I am excited to'".
 *
 * The standing-preference half of profile memory (planning/PROFILE-MEMORY.md).
 * Rendered whole into every prompt that asks for it and never ranked, so a
 * stated limit cannot lose a budget contest to trivia — see ai-chat/directives.ts.
 *
 * ## One live row per topic, and the old ones stay
 *
 * `topic` is the supersede key. A new statement on a topic does not edit the
 * old row: it is written as a new one and the old row's `superseded_by` points
 * at it, so every change is a pair the applicant can read and reverse, and a
 * rewrite cannot quietly lose half of what they said. Stopping one sets
 * `retired_at` instead, since there is nothing to point at. Live means both are
 * null.
 */
export const profile_directives = pgTable(
	'profile_directives',
	{
		id: serial().primaryKey().notNull(),
		profile_id: integer().notNull(),
		/** A key of DIRECTIVE_TOPICS. Text, not an enum: the code is the authority. */
		topic: varchar({ length: 64 }).notNull(),
		/** What they said, in their own words where possible. */
		statement: text().notNull(),
		/**
		 * Which generations read it: the assistant always, cover letters and
		 * application answers where the topic is about writing. Never the matcher
		 * — see Rule 4 in the plan.
		 */
		applies_to: jsonb().$type<string[]>().default(['chat']).notNull(),
		/** When they said it. Kept apart from `date_created` so an import keeps the original date. */
		stated_at: timestamp({ withTimezone: true, mode: 'date' })
			.default(sql`CURRENT_TIMESTAMP`)
			.notNull(),
		/** Which surface wrote it: `{type: 'chat' | 'mcp' | 'ui' | 'import' | 'undo'}`. */
		source: jsonb().$type<{ type: string }>().notNull(),
		/** The row that replaced this one. Null while it is live, or once it was stopped. */
		superseded_by: integer(),
		/** Set when they stopped it without a replacement. */
		retired_at: timestamp({ withTimezone: true, mode: 'date' }),
		date_created: timestamp({ withTimezone: true, mode: 'date' })
			.default(sql`CURRENT_TIMESTAMP`)
			.notNull(),
		date_updated: timestamp({ withTimezone: true, mode: 'date' })
	},
	(table) => [
		// The history read, and the cascade: FKs are not indexed for free here.
		index('profile_directives_profile_idx').on(table.profile_id),
		// One live row per topic, held by the database rather than by the write
		// path alone: two proposals applied at once would otherwise both find no
		// live row to supersede and leave two. Also the index the live read uses.
		uniqueIndex('profile_directives_live_topic_idx')
			.on(table.profile_id, table.topic)
			.where(sql`superseded_by IS NULL AND retired_at IS NULL`),
		foreignKey({
			columns: [table.profile_id],
			foreignColumns: [profiles.id],
			name: 'profile_directives_profile_foreign'
		}).onDelete('cascade'),
		foreignKey({
			columns: [table.superseded_by],
			foreignColumns: [table.id],
			name: 'profile_directives_superseded_by_foreign'
		})
	]
);

/**
 * Credentials for the MCP server: one key, one profile, one scope.
 *
 * ## Why this is not a scope column on `api_keys`
 *
 * That was the plan, and it is unsafe. `api_keys` rows are **devices** — the
 * key gets pasted into a tunnel client on a NAS, and holding one means being
 * able to drive a browser on the owner's machine. Two independent verifiers
 * read that table: `auth/api-key.ts` (which the job-import endpoints use) and a
 * hand-rolled copy in the cloud tree's tunnel server, which cannot import the
 * SvelteKit DB adapter and so re-implements the lookup in its own SQL.
 *
 * Neither reads a scope, and one of them lives in a different repository. So a
 * key minted as `read` and handed to a third-party agent would authenticate as
 * a device against both of them: a "read-only" credential whose real blast
 * radius includes the applicant's browser. A separate table cannot be confused
 * for a device by code that never queries it, which is a guarantee a column
 * cannot give.
 *
 * The prefix differs for the same reason (`sjsmcp_` against `sjs_`), so the two
 * are distinguishable before any lookup happens, and pasting one where the
 * other belongs fails at the format check.
 *
 * ## Why the profile is on the credential
 *
 * `api_keys` is deliberately user-scoped: a device is the same machine whichever
 * profile is active. This is the opposite — a capability authorizes against a
 * profile, and an agent should not be able to reach a second one by asking. The
 * binding is chosen once, in the app, where the consequences can be written out,
 * rather than in a per-call prompt inside someone else's client.
 */
export const mcp_keys = pgTable(
	'mcp_keys',
	{
		id: serial().primaryKey().notNull(),
		user_id: text().notNull(),
		/** The one profile this key may read and write. Never inferred at call time. */
		profile_id: integer().notNull(),
		name: varchar({ length: 255 }).notNull(),
		/**
		 * SHA-256 of the pasted key. Null on a connection made by signing in: it
		 * has no key of its own, and `mcp_oauth_tokens` holds what verifies.
		 */
		key_hash: varchar({ length: 64 }),
		/**
		 * AES-256-GCM, same as `api_keys.key_encrypted` and for the same reason:
		 * this is pasted into a long-lived client config, and the owner has to be
		 * able to read it back rather than re-configure every client that holds it.
		 */
		key_encrypted: text(),
		/**
		 * `read` | `propose` | `write`. Text rather than an enum because the tier
		 * table in `mcp/tiers.ts` is the authority on what each one permits.
		 *
		 * Defaults to `propose`: the safe end. A key that can only ask is useless
		 * in a way the user notices immediately; one that can write more than they
		 * meant is not.
		 */
		scope: varchar({ length: 16 }).default('propose').notNull(),
		/**
		 * `record` | `documents` — the second dimension, and it grades READS.
		 *
		 * `scope` above says how far a key may write, and said nothing at all
		 * about what it may see. That was fine while the server returned an
		 * applicant's own structured rows; it stopped being fine when it learned
		 * to return the text of what other people sent them — a recruiter's email,
		 * an offer, an interview transcript, an uploaded archive. Those are the
		 * largest untrusted blocks this system holds, and handing them to an agent
		 * that also holds a write scope is the combination `PROMPT-INJECTION.md`
		 * §10 is about.
		 *
		 * So an applicant can now mint "my record, never my correspondence".
		 * Defaults to `record`, the closed end, and for the same reason `scope`
		 * defaults to `propose`: a key that sees too little is noticed in one
		 * call, and one that sees too much is not noticed at all.
		 */
		read_scope: varchar({ length: 16 }).default('record').notNull(),
		expires_at: timestamp({ withTimezone: true, mode: 'date' }),
		last_used: timestamp({ withTimezone: true, mode: 'date' }),
		/**
		 * What the client said it was at its last `initialize`: the handshake's
		 * `clientInfo`, its `title` where it gave one and its `name` otherwise.
		 *
		 * Self-reported, so a label and never evidence: anything holding the key
		 * can call itself "Claude Code". Only the key's owner sees it, and nothing
		 * is decided on it. What it adds is the difference between "something used
		 * this key" and "Claude Code 2.1 did", which is the question someone asks
		 * right after pasting a key into an app. Null until a client connects, and
		 * again after one that did not say. Capped to fit in `mcp/keys.ts`.
		 */
		client_name: varchar({ length: 100 }),
		client_version: varchar({ length: 50 }),
		/**
		 * Where the app sent the person back to when it connected by signing in:
		 * a host (`claude.ai`), or `localhost` for an app on their own computer.
		 * Null for a pasted key. Unlike `client_name` this was checked, since the
		 * code that made the connection was delivered there.
		 */
		oauth_redirect_host: varchar({ length: 255 }),
		revoked: boolean().default(false).notNull(),
		date_created: timestamp({ withTimezone: true, mode: 'date' })
			.default(sql`CURRENT_TIMESTAMP`)
			.notNull()
	},
	(table) => [
		uniqueIndex('mcp_keys_key_hash_key').on(table.key_hash),
		index('mcp_keys_user_idx').on(table.user_id),
		foreignKey({
			columns: [table.user_id],
			foreignColumns: [users.id],
			name: 'mcp_keys_user_foreign'
		}).onDelete('cascade'),
		// Revoking the profile revokes its keys. A key bound to a deleted profile
		// has nothing left to authorize against.
		foreignKey({
			columns: [table.profile_id],
			foreignColumns: [profiles.id],
			name: 'mcp_keys_profile_foreign'
		}).onDelete('cascade')
	]
);

/**
 * Authorization codes: what an app gets when someone allows it on
 * `/oauth/authorize`, and trades once for a connection (`mcp/oauth/grants.ts`).
 *
 * The person's choices wait here, because there is no `mcp_keys` row until the
 * app has proved it is the one that asked. Creating it on "Allow" would list an
 * app that never came back.
 */
export const mcp_oauth_codes = pgTable(
	'mcp_oauth_codes',
	{
		id: serial().primaryKey().notNull(),
		code_hash: varchar({ length: 64 }).notNull(),
		user_id: text().notNull(),
		profile_id: integer().notNull(),
		scope: varchar({ length: 16 }).notNull(),
		read_scope: varchar({ length: 16 }).notNull(),
		/** What the connection will be called: the app's own name for itself. */
		name: varchar({ length: 255 }).notNull(),
		client_id: text().notNull(),
		redirect_uri: text().notNull(),
		/** PKCE, S256. Always there: a request without one is refused. */
		code_challenge: varchar({ length: 128 }).notNull(),
		expires_at: timestamp({ withTimezone: true, mode: 'date' }).notNull(),
		used_at: timestamp({ withTimezone: true, mode: 'date' }),
		/** The connection it became, so a code presented twice can end it. */
		mcp_key_id: integer(),
		date_created: timestamp({ withTimezone: true, mode: 'date' })
			.default(sql`CURRENT_TIMESTAMP`)
			.notNull()
	},
	(table) => [
		uniqueIndex('mcp_oauth_codes_code_hash_key').on(table.code_hash),
		index('mcp_oauth_codes_user_idx').on(table.user_id),
		index('mcp_oauth_codes_profile_idx').on(table.profile_id),
		index('mcp_oauth_codes_key_idx').on(table.mcp_key_id),
		index('mcp_oauth_codes_expires_idx').on(table.expires_at),
		foreignKey({
			columns: [table.user_id],
			foreignColumns: [users.id],
			name: 'mcp_oauth_codes_user_foreign'
		}).onDelete('cascade'),
		foreignKey({
			columns: [table.profile_id],
			foreignColumns: [profiles.id],
			name: 'mcp_oauth_codes_profile_foreign'
		}).onDelete('cascade'),
		foreignKey({
			columns: [table.mcp_key_id],
			foreignColumns: [mcp_keys.id],
			name: 'mcp_oauth_codes_key_foreign'
		}).onDelete('cascade')
	]
);

/**
 * The tokens of a connection made by signing in: an access token and the
 * refresh token that replaces both, one row per pair.
 *
 * They hold no rights of their own. The `mcp_keys` row does, and it is read on
 * every call, so revoking the connection ends every token at once and nothing
 * here has to be found and deleted.
 *
 * A row stays after its refresh token is used, until that token would have
 * expired. That is what tells a stolen copy presented later from a token that
 * never existed.
 */
export const mcp_oauth_tokens = pgTable(
	'mcp_oauth_tokens',
	{
		id: serial().primaryKey().notNull(),
		mcp_key_id: integer().notNull(),
		/** The app it was issued to; only that app may refresh it. */
		client_id: text().notNull(),
		access_hash: varchar({ length: 64 }).notNull(),
		access_expires_at: timestamp({ withTimezone: true, mode: 'date' }).notNull(),
		refresh_hash: varchar({ length: 64 }).notNull(),
		refresh_expires_at: timestamp({ withTimezone: true, mode: 'date' }).notNull(),
		refresh_used_at: timestamp({ withTimezone: true, mode: 'date' }),
		date_created: timestamp({ withTimezone: true, mode: 'date' })
			.default(sql`CURRENT_TIMESTAMP`)
			.notNull()
	},
	(table) => [
		uniqueIndex('mcp_oauth_tokens_access_hash_key').on(table.access_hash),
		uniqueIndex('mcp_oauth_tokens_refresh_hash_key').on(table.refresh_hash),
		index('mcp_oauth_tokens_key_idx').on(table.mcp_key_id),
		index('mcp_oauth_tokens_expires_idx').on(table.refresh_expires_at),
		foreignKey({
			columns: [table.mcp_key_id],
			foreignColumns: [mcp_keys.id],
			name: 'mcp_oauth_tokens_key_foreign'
		}).onDelete('cascade')
	]
);

/**
 * MCP tool calls per user per credit period: the counter behind the free
 * plan's allowance (planning/MCP-FREE-ALLOWANCE.md in sjs-ops).
 *
 * Per user, not per key, so a second key is not a second allowance. `period`
 * is the billing layer's period key: the credit period's start date in cloud,
 * the calendar month in oss. Only a `tools/call` that did not come back
 * `isError` counts.
 */
export const mcp_usage = pgTable(
	'mcp_usage',
	{
		id: serial().primaryKey().notNull(),
		user_id: text().notNull(),
		period: varchar({ length: 10 }).notNull(),
		calls: integer().default(0).notNull()
	},
	(table) => [
		foreignKey({
			columns: [table.user_id],
			foreignColumns: [users.id],
			name: 'mcp_usage_user_id_fkey'
		})
			.onUpdate('cascade')
			.onDelete('cascade'),
		unique('mcp_usage_user_id_period_key').on(table.user_id, table.period)
	]
);

/**
 * A write that was asked for by something that may not approve it.
 *
 * The counterpart to `capability_edits`: that table records writes that
 * happened, this one records writes that were *requested*. An approved request
 * becomes an edit, through the same `executeCapability` as every other write —
 * so approving here is not a second write path, and the result is undoable from
 * the same feed as everything else.
 *
 * ## Why not `agent_message_proposals`
 *
 * Same reason the edit log is not a column on it. Proposals cascade from
 * `agent_messages` → a conversation, and conversations get pruned; an MCP call
 * has no conversation to hang from in the first place. A pending change that
 * disappears is worse than one that was never made.
 *
 * ## Why the request is stored before the human sees it
 *
 * Because the record must not depend on the client. Elicitation, deep links and
 * inline confirmations are all things the *client* may or may not do; the row
 * exists either way, so "what did my agent ask for while I was away" has an
 * answer that no client capability can take away.
 *
 * Nothing here is trusted on the way back out. `fields` came from a model, so
 * approval re-authorizes, re-coerces and re-validates exactly as a chat
 * proposal does.
 */
export const capability_requests = pgTable(
	'capability_requests',
	{
		id: serial().primaryKey().notNull(),
		profile_id: integer().notNull(),
		/** Which surface asked. `mcp` today; the column exists so a second one can. */
		source: varchar({ length: 16 }).notNull(),
		/** Which credential asked, so revoking a key can be traced to what it wanted. */
		mcp_key_id: integer(),
		/** A key of CAPABILITIES. Text, not an enum: the registry is the authority. */
		capability: varchar({ length: 64 }).notNull(),
		target: jsonb().$type<{ id: number; label: string }>().notNull(),
		fields: jsonb().$type<Record<string, unknown>>().notNull(),
		/**
		 * What the row held when the request was made, for the diff the approver
		 * reads. Re-read at approval time before anything is written — this is what
		 * the card shows, not what the write acts on.
		 */
		previous: jsonb().$type<Record<string, unknown>>().notNull(),
		/** The agent's own account of why, shown to the human deciding. Untrusted text. */
		rationale: text().default('').notNull(),
		/** `pending` | `approved` | `rejected` | `replaced`. */
		status: varchar({ length: 16 }).default('pending').notNull(),
		decided_at: timestamp({ withTimezone: true, mode: 'date' }),
		/** The `capability_edits` row an approval produced, when it produced one. */
		edit_id: integer(),
		/**
		 * The request that took this one's place, when status is `replaced`: the
		 * same app asking again for the same entry, as a revision of this one.
		 * Always the newest, so an old link finds the version still waiting.
		 */
		replaced_by: integer(),
		date_created: timestamp({ withTimezone: true, mode: 'date' })
			.default(sql`CURRENT_TIMESTAMP`)
			.notNull()
	},
	(table) => [
		// The feed asks for this profile's pending ones, then its recent decided ones.
		index('capability_requests_profile_idx').on(table.profile_id, table.status, table.date_created),
		foreignKey({
			columns: [table.profile_id],
			foreignColumns: [profiles.id],
			name: 'capability_requests_profile_foreign'
		}).onDelete('cascade'),
		// The request outlives the credential: revoking a key must not erase what it
		// asked for while it was valid.
		foreignKey({
			columns: [table.mcp_key_id],
			foreignColumns: [mcp_keys.id],
			name: 'capability_requests_key_foreign'
		}).onDelete('set null')
	]
);

export type AiPrompts = typeof ai_prompts.$inferSelect;

export type AiChats = typeof ai_chats.$inferSelect;

export type AiGenerations = typeof ai_generations.$inferSelect;
