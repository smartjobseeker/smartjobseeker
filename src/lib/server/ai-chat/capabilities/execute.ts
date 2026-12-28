/**
 * Validating the fields of a proposal, and writing it.
 */
import { z } from 'zod';
import { coerceValue, WIRE_TYPES } from '#lib/server/utils/field-kinds.ts';
import { labelFor } from '../field-changes';
import type { EditSource } from '../edit-log';
import { ApplyRefusal } from '../apply-refusal';
import type {
	Capability,
	CapabilityTarget,
	CapabilityActor,
	WriteContext,
	WriteTurn
} from './types';
import { CAPABILITIES } from './registry';

/**
 * Keep only the keys that belong to this capability, coerced to real types.
 *
 * Two things at once because they are the same chokepoint — every path from a
 * model's output to a write goes through here, on the way in *and* again at
 * apply time:
 *
 *  - buildProposalSchema merges the live capabilities' fields into one object
 *    for the provider's benefit, so a model can put a job field in an
 *    application proposal and have it validate. This is where that is dropped.
 *  - the wire types are deliberately loose (see WIRE_TYPES), so "55,000" and a
 *    bare "remote" are turned into 55000 and ["remote"] here rather than
 *    reaching a column.
 */
export function pickCapabilityFields(
	capability: Capability,
	fields: Record<string, unknown>
): Record<string, unknown> {
	const kinds = CAPABILITIES[capability].fields;
	return Object.fromEntries(
		Object.entries(fields)
			.filter(([key]) => key in kinds)
			.map(([key, value]) => [key, coerceValue(kinds[key], value)])
	);
}

/**
 * The escaping set, and deliberately not any `&word;`.
 *
 * This must never refuse a sentence someone wrote, so it matches only the
 * characters an HTML escaper produces, named and numeric. Measured zero matches
 * across every profile text column in the database when it was added.
 */
const HTML_ENTITY =
	/&(?:amp|lt|gt|quot|apos|nbsp|#0*(?:34|38|39|60|62)|#[xX]0*(?:22|26|27|3[cCeE]));/;

/**
 * An HTML entity in a value that is going onto a CV.
 *
 * Nothing downstream renders markup — the resume components have no `{@html}`,
 * so Svelte escapes on output and a stored `&amp;` reaches the page as those
 * five characters. The applicant reads `Lit &amp; Web Components` on a document
 * they are about to send to someone.
 *
 * It gets in when a model copies text out of its own rendered output instead of
 * composing it, and every later stage is blind to it: the value is a valid
 * string, `validate` has no opinion about it, and the diff renders it
 * faithfully — so the proposal a person reads looks exactly like what they
 * meant. The one place it currently fails loudly is by accident, when the text
 * happens to be a name something else has to match: a category called
 * "AI &amp; LLM engineering" resolves to nothing. Free text has no such luck.
 *
 * Returns the message rather than throwing, because both call sites already
 * have a refusal shape and the agent that sent it can fix it and retry.
 */
export function htmlEntityError(fields: Record<string, unknown>): string | null {
	for (const [name, value] of Object.entries(fields)) {
		for (const text of Array.isArray(value) ? value : [value]) {
			if (typeof text !== 'string') continue;
			const found = text.match(HTML_ENTITY)?.[0];
			if (found) {
				return (
					`${name} contains the HTML entity "${found}", which would be stored and ` +
					`shown literally on the document. Send the character itself instead.`
				);
			}
		}
	}
	return null;
}

/**
 * One capability's fields as a single object schema — the shape a TOOL has.
 *
 * Distinct from `buildProposalSchema`, which flattens every live capability into
 * one change-list for a single structured-output turn. That shape suits the chat
 * and nothing else: it exists because the assistant answers and proposes in the
 * same breath, and because models under-fill wide optional objects. A caller
 * that already knows which capability it wants and is not also writing a reply —
 * a LangChain tool binding, an MCP server exposing one tool per capability —
 * wants this instead.
 *
 * zod rather than JSON Schema because `bindTools` and `DynamicStructuredTool`
 * take zod directly, and because a JSON Schema is one `zodToJsonSchema` away
 * while the reverse is not. Built from the same `fields` map as the prompt, the
 * coercion and the proposal card, so a capability cannot grow a field that only
 * some of its surfaces know about.
 */
export function capabilityFieldSchema(capability: Capability) {
	return z.object(
		Object.fromEntries(
			Object.entries(CAPABILITIES[capability].fields).map(([name, kind]) => [
				name,
				WIRE_TYPES[kind]
			])
		)
	);
}

/** Why a write was refused, for a caller to map onto its own error shape. */
/**
 * `stale`: a stored request whose before-image no longer matches the row, so
 * writing it would overwrite whatever changed since it was asked for.
 */
export type CapabilityRefusal = 'unauthorized' | 'empty' | 'invalid' | 'stale';

export type CapabilityOutcome =
	/**
	 * `previous` is what the written fields held immediately before, read inside
	 * the same call rather than by the caller beforehand — a caller reading it
	 * first would record a before-image from before its own authorize/validate
	 * round trip, which is exactly the window in which it can go stale.
	 *
	 * Only the fields being written appear in it, so it pairs one-for-one with
	 * what was proposed and can be replayed as an undo.
	 */
	| {
			ok: true;
			previous: Record<string, unknown>;
			/**
			 * The `capability_edits` row this write produced — the handle an undo is
			 * addressed by, and null when the log write itself failed.
			 *
			 * Nullable rather than absent because the write succeeded either way, and
			 * a caller must not be able to mistake "not logged" for "not written".
			 */
			editId: number | null;
			/**
			 * The row this write created, for the capabilities that create one.
			 *
			 * Null for every edit, and that is the honest answer rather than a
			 * missing case: an edit changed a row that already existed, and the
			 * target it was called with already names it.
			 */
			created: CapabilityTarget | null;
	  }
	| { ok: false; reason: CapabilityRefusal; error: string };

/** What `executeCapability` records as a write's before-image. See CapabilityDef.beforeImage. */
async function beforeImageOf(
	capability: Capability,
	target: CapabilityTarget,
	current: Record<string, unknown>,
	actor: CapabilityActor,
	fields: Record<string, unknown>,
	context: WriteContext
): Promise<Record<string, unknown>> {
	const def = CAPABILITIES[capability];
	if (def.beforeImage) return def.beforeImage(target, current, actor, fields, context);
	return Object.fromEntries(
		Object.keys(fields)
			.filter((key) => key in current)
			.map((key) => [key, current[key]])
	);
}

/**
 * A value as it reads back out of a jsonb column, keys in one order.
 *
 * A stored before-image went through JSON on the way in — a Date became its
 * ISO string, an undefined dropped out, and jsonb reorders object keys — so the
 * fresh image is put through the same trip before the two are compared.
 */
function canonical(value: unknown): string {
	const plain: unknown = JSON.parse(JSON.stringify(value ?? null));
	const sort = (v: unknown): unknown =>
		Array.isArray(v)
			? v.map(sort)
			: v && typeof v === 'object'
				? Object.fromEntries(
						Object.keys(v)
							.sort()
							.map((k) => [k, sort((v as Record<string, unknown>)[k])])
					)
				: v;
	return JSON.stringify(sort(plain));
}

/**
 * The guarded keys whose value has moved between a stored before-image and a
 * fresh one: what was there when a request was asked for, and what is there
 * now. Empty when nothing it would replace has changed.
 *
 * The case it exists for is two requests for the same field. Each writes the
 * whole field, so approving the older one after the newer would quietly put
 * the older text back; the stored image is what says the request was written
 * against something that is no longer there.
 */
export function changedSince(
	capability: Capability,
	stored: Record<string, unknown>,
	fresh: Record<string, unknown>
): string[] {
	const def = CAPABILITIES[capability];
	if (!def) return [];
	const keys = def.beforeImage ? (def.guardedKeys ?? []) : Object.keys(stored);
	return keys.filter(
		(key) =>
			// A key the stored image lacks and the fresh one has came in since: a text
			// that was a draft then and is marked final now (SEC-071).
			(key in stored || fresh[key] != null) && canonical(stored[key]) !== canonical(fresh[key])
	);
}

function staleError(moved: string[]): string {
	const named = moved.map((key) => labelFor(key).toLowerCase()).join(', ');
	return (
		`This was asked for against an earlier version (${named}), which has changed since. ` +
		`Applying it would overwrite that change, so discard it and ask for a new one.`
	);
}

/** A write as it stands once everything that can refuse it has been asked. */
type PreparedWrite =
	| {
			ok: true;
			current: Record<string, unknown>;
			fields: Record<string, unknown>;
			previous: Record<string, unknown>;
	  }
	| {
			ok: false;
			reason: CapabilityRefusal;
			error: string;
			/** The guarded keys that moved, for a `stale` refusal. */
			moved?: string[];
	  };

/**
 * Everything `executeCapability` asks before it writes, and nothing it does
 * after: authorize, re-read, coerce, validate, and the before-image.
 *
 * Its own function so the question can be asked without the write. A request
 * waiting on a page is asked it before anyone presses Apply (`writeRefusal`),
 * and the page and the approval cannot answer differently while both are this.
 */
async function prepareWrite(
	capability: Capability,
	target: CapabilityTarget,
	actor: CapabilityActor,
	rawFields: Record<string, unknown>,
	context: WriteContext
): Promise<PreparedWrite> {
	const expected = context.approval?.stored;
	const def = CAPABILITIES[capability];

	if (!(await def.authorize(target, actor))) {
		return {
			ok: false,
			reason: 'unauthorized',
			error: 'You can no longer make this change.'
		};
	}

	// Current values re-read now, not as they were when this was proposed: a
	// partial edit is merged over whatever is there, and merging stale values
	// around the changed field would quietly revert anything that happened since.
	const current = await def.current(target, actor);
	const fields = pickCapabilityFields(capability, rawFields);
	// A verb whose whole content is *which row* legitimately carries no fields —
	// hiding an entry says everything it has to say by naming one. The refusal
	// is for a capability that asked for values and got none, which is a model
	// that produced nothing while its reply promised otherwise.
	if (
		!def.noFieldsNeeded &&
		Object.keys(def.fields).length > 0 &&
		Object.keys(fields).length === 0
	) {
		return { ok: false, reason: 'empty', error: 'Nothing to change.' };
	}

	// Before validate, not inside it: no capability has an opinion about this and
	// every one of them would need the same one.
	const escaped = htmlEntityError(fields);
	if (escaped) return { ok: false, reason: 'invalid', error: escaped };

	const valid = def.validate(fields, current);
	if (!valid.ok) return { ok: false, reason: 'invalid', error: valid.error };

	// Narrowed to the fields actually being written, before apply() runs. A
	// capability with no prior row for a field (add_activity_record has none at
	// all) simply contributes nothing here, which reads correctly as "there was
	// nothing there".
	//
	// A capability whose write is not a field patch overrides this: `hide_*`
	// carries no fields, so the narrowing would give `{}` and an undo would have
	// nothing to put back. See CapabilityDef.beforeImage.
	let previous: Record<string, unknown>;
	try {
		previous = await beforeImageOf(capability, target, current, actor, fields, context);
	} catch (err) {
		if (err instanceof ApplyRefusal) return { ok: false, reason: 'invalid', error: err.message };
		throw err;
	}

	// Against the image read just now. When a write follows, it follows inside
	// the same call, so the window between this check and the write is
	// `executeCapability`'s and not a page's.
	if (expected) {
		const moved = changedSince(capability, expected, previous);
		if (moved.length > 0) {
			return { ok: false, reason: 'stale', error: staleError(moved), moved };
		}
	}

	return { ok: true, current, fields, previous };
}

/**
 * Why this write would be refused right now, without making it. Null when
 * `executeCapability` would go on to write.
 *
 * For a stored request on a page, before anyone presses Apply: approval would
 * refuse one whose row is gone, whose text has changed since, or whose entry
 * has been added in the meantime, and a button that can only fail is worse
 * than saying why. `expected` is the before-image the request was recorded
 * with, as it is for the write itself.
 *
 * It writes nothing. A read that throws is the caller's to handle.
 */
export async function writeRefusal(
	capability: Capability,
	target: CapabilityTarget,
	actor: CapabilityActor,
	rawFields: Record<string, unknown>,
	expected: Record<string, unknown>
): Promise<{ reason: CapabilityRefusal; error: string; moved: string[] } | null> {
	const prepared = await prepareWrite(capability, target, actor, rawFields, {
		source: 'mcp',
		approval: { stored: expected }
	});
	if (prepared.ok) return null;
	return { reason: prepared.reason, error: prepared.error, moved: prepared.moved ?? [] };
}

/**
 * Authorize, re-read, coerce, validate, write — the whole of a capability's
 * write path, with nothing HTTP in it.
 *
 * Extracted so the proposal endpoint is not the only way to reach `apply`. It is
 * the only *caller* today; it should not also be the only place the order of
 * these five steps is written down. An MCP server exposing capabilities as tools
 * resolves a target through `CAPABILITIES[c].resolve` and then calls this, and
 * gets re-authorization and re-validation because they are here rather than in a
 * route it does not share.
 *
 * Everything is re-derived from the database on the way through. Whatever the
 * caller holds — a stored proposal, a tool call, a form post — came from a model
 * or a client and is treated as a request, not as fact. In particular
 * `authorize` runs again here even when the caller has already asked: a proposal
 * can sit in a resumable thread for twelve hours, and rights are lost inside
 * that window, not only outside it.
 */
export async function executeCapability(
	capability: Capability,
	target: CapabilityTarget,
	actor: CapabilityActor,
	rawFields: Record<string, unknown>,
	source: EditSource,
	options: {
		/**
		 * The before-image a stored request was recorded with. When given, the
		 * write is refused (`stale`) if the guarded part of it no longer matches
		 * the row: approving a request written against older text would otherwise
		 * put that text's replacement over whatever changed since. Giving it says
		 * that a person approved this write.
		 */
		expected?: Record<string, unknown>;
		/** The chat turn the write was made in, for a capability that records it. */
		turn?: WriteTurn;
	} = {}
): Promise<CapabilityOutcome> {
	const def = CAPABILITIES[capability];

	// Every refusal there is comes out of this one call. See `prepareWrite`.
	const context: WriteContext = {
		source,
		turn: options.turn,
		...(options.expected ? { approval: { stored: options.expected } } : {})
	};
	const prepared = await prepareWrite(capability, target, actor, rawFields, context);
	if (!prepared.ok) return { ok: false, reason: prepared.reason, error: prepared.error };
	const { current, fields, previous } = prepared;

	// An add hands back the row it made; everything else writes to the target it
	// was given and returns nothing. See CapabilityDef.apply.
	let created: CapabilityTarget | null;
	try {
		created = (await def.apply(target, fields, current, actor, context)) ?? null;
	} catch (err) {
		if (err instanceof ApplyRefusal) return { ok: false, reason: 'invalid', error: err.message };
		throw err;
	}

	// After the write, and never able to undo it. The change already happened;
	// throwing here would report a failure for something that succeeded and
	// invite the caller to retry it, and a double-applied edit is worse than a
	// missing log row. Imported lazily so that every test touching the registry
	// does not also have to mock the log's table — the same fix the profile_edits
	// context source needed, for the same reason.
	let editId: number | null = null;
	try {
		const { recordEdit } = await import('../edit-log');
		editId = await recordEdit({
			profileId: actor.profileId,
			source,
			capability,
			// The created row where there is one, not the profile the add was
			// addressed to. `write.ts` logs a person's add the same way, and the
			// whole premise of that log is that one action name means one change
			// whoever made it — an entry reading "their role projects" said only
			// which list had grown.
			target: created ?? target,
			fields,
			previous
		});
	} catch (e) {
		console.error(`[capabilities] ${capability} applied but was not logged`, e);
	}

	return { ok: true, previous, editId, created };
}
