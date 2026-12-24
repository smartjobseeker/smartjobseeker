/**
 * What the assistant may *change* on the page the user is on.
 *
 * The read side of the chat is a registry already: `SOURCES` in
 * generation-context.ts teaches every caller one evidence source, and a route
 * scope just lists the keys it wants. This is the same shape for writes — add a
 * CAPABILITIES entry, name it in a route scope, and the assistant can propose
 * that edit everywhere the scope applies.
 *
 * Keying by capability rather than by page is what makes it reusable: an
 * application page wants to edit both the application *and* the manually-created
 * job behind it, and `edit_job_details` gets there by resolving
 * `application.job_id` instead of a route param. One entry, two routes, one
 * permission check.
 *
 * Three rules hold for every entry:
 *
 *  1. **Nothing is ever applied automatically.** A capability produces a
 *     proposal; the user applies it. The registry has no path that writes as a
 *     side effect of a chat turn. The one exception sits outside it, behind a
 *     flag that is off unless set: `direct-log.ts` writes a timeline entry
 *     the applicant's own words say happened, and the card becomes a receipt
 *     with an Undo (planning/LOG-AS-YOU-GO.md, PROMPT-INJECTION.md §11).
 *  2. **`authorize` is never implied.** `resolveEntity` in chat-context.ts
 *     resolves any job to any signed-in user, because /jobs/[id] renders any job
 *     to any signed-in user. Edit rights are a separate question, asked here,
 *     and asked again at apply time.
 *  3. **Absent means unchanged.** Proposals are partial. A field the model
 *     omits keeps its current value; only an explicit null clears a column.
 *     Both providers in use here drop nullable fields they have no opinion on
 *     (see the gpt-oss/Gemini notes in the prompt contracts below), so the
 *     failure mode of a confused model is proposing nothing, never wiping a row.
 */

export { ApplyRefusal } from './apply-refusal';

/** Re-exported so a capability's `fields` map can be typed without reaching past this module. */
export type { FieldKind } from '#lib/server/utils/field-kinds.ts';

/** The same diff over a field list the caller names. See `field-changes.ts`. */
export { describeFieldChanges } from './field-changes';

export {
	type Capability,
	type CapabilityTarget,
	type CapabilityActor,
	type CapabilityDef,
	type WriteContext,
	type LiveCapability
} from './capabilities/types';
export { jobLabel, applicationLabel } from './capabilities/jobs';
export { CAPABILITIES } from './capabilities/registry';
export { TARGET_LIST_CAP, resolveCapabilities } from './capabilities/resolve';
export {
	pickCapabilityFields,
	htmlEntityError,
	capabilityFieldSchema,
	type CapabilityRefusal,
	type CapabilityOutcome,
	changedSince,
	writeRefusal,
	executeCapability
} from './capabilities/execute';
export {
	liveLanguages,
	buildProposalSchema,
	fieldsFromChanges,
	type ProposedChange,
	describeProposalChanges,
	renderCapabilityBlock,
	CAPABILITY_PROMPT_BUDGET_CHARS,
	fitMatchedCapabilities,
	renderCapabilityPrompt
} from './capabilities/prompt';
