/**
 * One change: resolve its target, decide its tier, then write it or record a request.
 */
import {
	CAPABILITIES,
	executeCapability,
	htmlEntityError,
	pickCapabilityFields,
	type Capability,
	type CapabilityActor,
	type CapabilityTarget
} from '#lib/server/ai-chat/capabilities.ts';
import { ApplyRefusal } from '#lib/server/ai-chat/apply-refusal.ts';
import { coerceField } from '#lib/server/utils/field-kinds.ts';
import { readOwnedRows } from '#lib/server/profile/write.ts';
import {
	isOfferedField,
	languageList,
	languagesOf,
	parseTranslationField,
	staleTranslations
} from '#lib/server/profile/section-translations.ts';
import { createNotification } from '#lib/server/notifications.ts';
import { recentDirectWrites } from '../burst';
import { targetingFor } from '../entities';
import {
	countRequests,
	createRequest,
	pendingRequestIds,
	requestPath,
	requestUrl,
	TooManyWaiting
} from '../requests';
import { dispositionFor, isUnchanged, tierForWrite } from '../tiers';
import { pageFor, sectionFor } from '../tools';
import { holdWrite } from '../writes-under-way';
import type { VerifiedMcpKey } from '../keys';
import { absoluteUrl, type Args, argInt, type ToolResult, fail, ok } from './result';

/* ------------------------------------------------------------------ *
 * Writes
 * ------------------------------------------------------------------ */

/**
 * The row a write names, resolved without trusting the id it was given.
 *
 * Two shapes, because the two families of capability are addressed differently:
 *
 * - A **job or an application** is named by its own id, resolved through
 *   `entities.ts` against what this profile can reach. That module also refuses
 *   an unedittable job here rather than at the gate, so the agent is told it
 *   never could rather than that it no longer can.
 * - A **profile section row** is found by listing the section's rows and
 *   matching the id among them — `resolveMany` rather than a read by id, so an
 *   MCP call can only reach rows the registry would already have offered.
 *
 * `executeCapability` re-authorizes on the far side of both. This is about not
 * building a second way in, never about being the only check.
 */
async function resolveTarget(
	capability: Capability,
	args: Args,
	actor: CapabilityActor
): Promise<{ target: CapabilityTarget } | { error: string }> {
	const def = CAPABILITIES[capability];
	const targeting = targetingFor(capability);

	if (targeting) {
		const id = argInt(args, targeting.arg);
		if (id === null) {
			return { error: `${targeting.arg} is required. Call ${targeting.listTool} to find it.` };
		}
		return targeting.resolve(id, actor);
	}

	// The profile's own single row, and an add's not-yet-row, are the two shapes
	// with nothing for a caller to name. Both ask the capability to resolve from
	// the actor; they differ only in what a failure means.
	if (def.singleton) {
		const target = await def.resolve(null, actor);
		return target ? { target } : { error: 'That setting is not available on this profile.' };
	}

	if (capability.startsWith('add_')) {
		const target = await def.resolve(null, actor);
		return target ? { target } : { error: 'That section cannot be added to right now.' };
	}

	const entryId = argInt(args, 'entry_id');
	if (entryId === null) {
		return { error: 'entry_id is required. Call read_profile_section to find it.' };
	}

	const candidates = (await def.resolveMany?.(null, actor)) ?? [];
	const target = candidates.find((row) => row.id === entryId);
	if (!target) {
		// A row the section has and this verb does not offer. Only `show_*` narrows
		// its targets that way, to the rows that are hidden, and "there is no
		// entry" would send an agent looking for an id it already holds.
		const section = sectionFor(capability);
		if (capability.startsWith('show_') && section) {
			const rows = await readOwnedRows(section, { profileId: actor.profileId });
			if (rows.some((row) => Number(row.id) === entryId)) {
				return {
					error:
						`Entry ${entryId} in ${section} is not hidden: it already prints on their ` +
						`documents, so there is nothing to show. No request was made.`
				};
			}
		}
		return {
			error:
				`There is no entry ${entryId} in ${sectionFor(capability)} on this profile. ` +
				`Call read_profile_section for the current ids.`
		};
	}

	return { target };
}

/**
 * How much of one value the applied result and the request card echo back.
 *
 * Far more generous than the queue's 200, because this is one change rather
 * than a list of them and the whole of a rewritten summary is worth reading.
 * Bounded at all because the values here can be a WHOLE TEXT: a capability
 * writing a new version of a cover letter carries the letter, and echoing
 * 60,000 characters back at the agent that just sent them is context spent on
 * information it already has. Cut values say their true length, so an excerpt
 * is never mistaken for the whole value — and the untouched original is a read
 * tool away either side.
 */
const DIFF_VALUE_CHARS = 1000;

function diffValue(value: unknown, blank: string): string {
	if (value === null || value === undefined || value === '') return blank;
	const text = String(value);
	return text.length > DIFF_VALUE_CHARS
		? `${text.slice(0, DIFF_VALUE_CHARS)}… (${text.length} characters in total)`
		: text;
}

/** `before → after`, for the field values that are actually changing. */
function renderDiff(
	previous: Record<string, unknown>,
	fields: Record<string, unknown>
): { text: string; diff: Record<string, { before: unknown; after: unknown }> } {
	const diff: Record<string, { before: unknown; after: unknown }> = {};
	for (const [name, after] of Object.entries(fields)) {
		diff[name] = { before: previous[name] ?? null, after };
	}

	const lines = Object.entries(diff).map(([name, { before, after }]) => {
		const from = diffValue(before, '(empty)');
		const to = diffValue(after, '(cleared)');
		return `  ${name}:\n    before: ${from}\n    after:  ${to}`;
	});

	// The structured half is cut the same way. A client that shows a model that
	// half and not the text was handed every letter it wrote back whole.
	const cut = (value: unknown) =>
		typeof value === 'string' && value.length > DIFF_VALUE_CHARS ? diffValue(value, '') : value;
	const shown = Object.fromEntries(
		Object.entries(diff).map(([name, { before, after }]) => [
			name,
			{ before: cut(before), after: cut(after) }
		])
	);

	return { text: lines.join('\n'), diff: shown };
}

/**
 * A value this call cannot write as sent, and what to send instead.
 *
 * `pickCapabilityFields` is lenient on purpose: in the chat, a model that writes
 * "sometime in 2019" into a date proposes nothing, and the value becomes null.
 * Over this server that null is a CLEAR, and the agent that sent it is right
 * there to be told and to retry, so it is told: a date, number, yes/no or web
 * address that does not read as one is refused, and the row is left alone.
 *
 * So is a value of the wrong shape: an object in a text field would be stored
 * as its string form, and no client's schema check is certain to stop one.
 *
 * The text "null" is refused in any field. It is what a client sends for
 * "clear this" when the schema offers it no null, and it was stored as a
 * project's link four times before the schemas said a field may be null.
 */
function unreadableField(capability: Capability, args: Args): string | null {
	const kinds = CAPABILITIES[capability].fields;
	for (const [name, value] of Object.entries(args)) {
		if (!(name in kinds)) continue;
		if (typeof value === 'string' && /^\s*(null|undefined)\s*$/i.test(value)) {
			return (
				`${name} is the text "${value.trim()}". To clear a field, send null ` +
				`(not in quotes) or an empty string. Nothing was written.`
			);
		}
		// An object where a single value belongs, or anything but a list where a
		// list does. Coercion would write it as the text "[object Object]", which
		// is what one version of a letter said before this refused it.
		const list = kinds[name] === 'stringArray' || kinds[name] === 'intArray';
		if (typeof value === 'object' && value !== null && !(list && Array.isArray(value))) {
			return (
				`${name} was sent as ${Array.isArray(value) ? 'a list' : 'an object'}, and it takes ` +
				`${list ? 'a list of values' : 'one value'}. Send the ${list ? 'list' : 'value'} ` +
				`itself. Nothing was written.`
			);
		}
		const result = coerceField(kinds[name], value);
		if (!result.ok) return `${name}: ${result.error}. Nothing was written.`;
	}
	return null;
}

/**
 * How a write's result is worded for the call that was made.
 *
 * A capability answers in its own terms: its field names, and the per-kind
 * tools its contract points at. A call that came in through a folded tool, or
 * from a client given the generic list, sent other names and has other tools,
 * so what the capability says is put into those (folded.ts).
 */
export interface Wording {
	say: (text: string) => string;
	/** The capability's field names, and the name each was sent under. */
	short: Record<string, string>;
}

/** The longest "why". It is kept with the request and read back on every list of them. */
const RATIONALE_MAX = 2000;

/** How many requests may wait on one profile: more than anyone would read through. */
const MAX_WAITING_REQUESTS = 100;

export async function runWrite(
	capability: Capability,
	args: Args,
	key: VerifiedMcpKey,
	wording?: Wording
): Promise<ToolResult> {
	const place = holdWrite(key.profileId);
	try {
		return await writeOrAsk(capability, args, key, place.others, wording);
	} finally {
		place.release();
	}
}

async function writeOrAsk(
	capability: Capability,
	args: Args,
	key: VerifiedMcpKey,
	/** Writes on this profile that were under way when this one came in. */
	othersUnderWay: number,
	wording?: Wording
): Promise<ToolResult> {
	const actor: CapabilityActor = { profileId: key.profileId, isStaff: false };
	const def = CAPABILITIES[capability];
	const say = wording?.say ?? ((text: string) => text);
	const sentAs = <T>(fields: Record<string, T>): Record<string, T> =>
		Object.fromEntries(
			Object.entries(fields).map(([name, value]) => [wording?.short[name] ?? name, value])
		);

	const resolved = await resolveTarget(capability, args, actor);
	if ('error' in resolved) return fail(say(resolved.error));
	const { target } = resolved;

	const unreadable = unreadableField(capability, args);
	if (unreadable) return fail(say(unreadable));

	const current = await def.current(target, actor);
	const sent = pickCapabilityFields(capability, args);

	if (!def.noFieldsNeeded && Object.keys(def.fields).length > 0 && Object.keys(sent).length === 0) {
		const offered = Object.keys(def.fields).filter((field) =>
			isOfferedField(field, languagesOf(current))
		);
		return fail(
			`No recognised fields. This tool writes: ${offered.join(', ')} — ` +
				`use the full names including the prefix.`
		);
	}

	// A value identical to the one the row already holds is not a change, and
	// asking the applicant to approve it is a card that says nothing and still
	// has to be read. Dropped BEFORE the tier is decided, which is also what
	// makes a call that re-states three fields and edits a fourth empty one
	// direct rather than a request — nothing it writes replaces anything.
	//
	// Adds are exempt: their `current` is the section's inventory, not this row's
	// values, so there is nothing here to compare against.
	const changed =
		capability.startsWith('add_') || Object.keys(def.fields).length === 0
			? sent
			: Object.fromEntries(
					Object.entries(sent).filter(
						([name, value]) => !(name in current) || !isUnchanged(current[name], value)
					)
				);

	if (Object.keys(sent).length > 0 && Object.keys(changed).length === 0) {
		return ok(
			`Nothing to change — every value sent is already what "${target.label}" holds. ` +
				`No request was made and nothing was written.`,
			{ applied: false, unchanged: true, target: target.label }
		);
	}

	// The narrowing decides whether there is anything to do; it does not decide
	// what gets written. For a capability whose fields are one state rather than
	// a patch, dropping a field because it matches the row turns "leave this as
	// it is" into "it was not sent" — and `update_application_status` clears a
	// stage that was not sent. See CapabilityDef.writesOneState.
	const fields = def.writesOneState ? sent : changed;

	// Validated before the tier is decided, so a malformed request is answered as
	// malformed rather than queued for a person to read and reject. Escaped text
	// is the sharpest case of that: a request carrying `&amp;` reads correctly in
	// the approval UI and is wrong only once it is on a document.
	const escaped = htmlEntityError(fields);
	if (escaped) return fail(escaped);

	const valid = def.validate(fields, current);
	if (!valid.ok) return fail(say(valid.error));

	// A rewritten English field whose translation this call leaves alone. Not a
	// refusal — see `staleTranslations` — but the one consequence of the write an
	// agent cannot see in its own result, and how the Dutch CV used to go stale
	// behind every agent edit.
	const stale = staleTranslations(fields, current);
	const staleNote = staleTranslationNote(stale);
	const staleData = stale.length > 0 ? { stale_translations: stale } : {};

	const rationale = typeof args.rationale === 'string' ? args.rationale.trim() : '';
	if (!rationale) {
		return fail('rationale is required — the applicant reads it when deciding.');
	}
	if (rationale.length > RATIONALE_MAX) {
		return fail(
			`rationale is ${rationale.length} characters, and at most ${RATIONALE_MAX} are kept. ` +
				`Say in a few sentences why.`
		);
	}

	const alreadyWritten = await recentDirectWrites(key.profileId);
	const decision = tierForWrite({
		capability,
		current,
		fields,
		recentDirectWrites: alreadyWritten + othersUnderWay
	});
	const disposition = dispositionFor(decision.tier, key.scope);

	if (disposition === 'refused') {
		return fail(
			`This key is read-only, so it cannot change anything. Its scope is set on the ` +
				`applicant's MCP keys page.`
		);
	}

	// Only the fields being written, matching what `executeCapability` records as
	// its before-image, so a request's diff and an edit's undo describe the same
	// thing.
	const previous = Object.fromEntries(
		Object.keys(fields)
			.filter((name) => name in current)
			.map((name) => [name, current[name]])
	);

	if (disposition === 'request') {
		let image: Record<string, unknown>;
		try {
			image = def.beforeImage
				? await def.beforeImage(target, current, actor, fields, { source: 'mcp', approval: {} })
				: previous;
		} catch (err) {
			if (err instanceof ApplyRefusal) return fail(say(err.message));
			throw err;
		}
		// Asking again for the same entry is revising: the applicant asked for
		// other wording, and this is it. Whatever already waits there, from this
		// app or another, is folded into this one. See `createRequest`.
		const filed = await createRequest({
			profileId: key.profileId,
			source: 'mcp',
			mcpKeyId: key.keyId,
			capability,
			target,
			fields,
			previous: image,
			rationale,
			asked: Object.keys(sent),
			current,
			maxWaiting: MAX_WAITING_REQUESTS
		}).catch((err: unknown) => {
			if (err instanceof TooManyWaiting) return null;
			throw err;
		});
		if (!filed) {
			return fail(
				`${MAX_WAITING_REQUESTS} changes already wait for the applicant, so no more can be ` +
					`asked for now. They decide on them at ${absoluteUrl('/data/ai-changes')}. Tell them so.`
			);
		}
		const { id: requestId, replaced, carried, overlapping } = filed;

		// A revision they asked for in the conversation is not news, and the
		// notification for the first draft already leads to this one. Another app
		// taking the place of a request they were told about is, so that is said.
		if (replaced.length === 0 || filed.replacedOtherApps) {
			await notifyRequest(key, capability, target, requestId);
		}

		const revision = revisionNote(replaced, carried, overlapping);

		// The diff is the card as the applicant will read it, carried fields too.
		const { text, diff } = renderDiff(sentAs(filed.previous), sentAs(filed.fields));
		const link = requestUrl(requestId);
		const approval = def.approvalNote?.(filed.previous) ?? '';
		const approvalSaid = approval ? `\n${say(approval)}\n` : '';

		// The queue as it stands, read after the revision above withdrew what it
		// replaced. See `waitingNote`.
		const [waitingIds, waitingTotal] = await Promise.all([
			pendingRequestIds(key.profileId, WAITING_IDS_SHOWN),
			countRequests(key.profileId, ['pending'])
		]);

		return ok(
			`Not applied — this needs the applicant's approval. ${decision.reason}\n\n` +
				`Asked to ${def.title.toLowerCase()} on "${target.label}".\n` +
				(text ? `\n${text}\n` : '') +
				approvalSaid +
				revision +
				`\nThey decide at ${link}. There is no way for you to approve it; ` +
				`tell them it is waiting and carry on.` +
				waitingNote(waitingIds, waitingTotal) +
				staleNote,
			{
				applied: false,
				request_id: requestId,
				review_at: link,
				reason: decision.reason,
				target: target.label,
				...notesFor(approvalSaid, revision, staleNote),
				diff,
				...(replaced.length > 0 ? { replaces: replaced } : {}),
				...(overlapping.length > 0 ? { also_pending: overlapping } : {}),
				waiting: { total: waitingTotal, request_ids: waitingIds },
				...staleData
			}
		);
	}

	const outcome = await executeCapability(capability, target, actor, fields, 'mcp');
	if (!outcome.ok) return fail(say(outcome.error));

	// Tier 1 is the tier that writes with nobody watching, so the applicant is
	// told an agent has started — once per window, on the first one, rather than
	// per write. A notification per add would be twenty of them for a session's
	// work, and twenty notifications is the same as none.
	if (alreadyWritten === 0) {
		await notify(key, {
			title: 'A connected app is changing your profile',
			message:
				`${key.name} started making changes directly — it began with ` +
				`"${def.title.toLowerCase()}" on "${target.label}".`,
			link: '/data/ai-changes'
		});
	}

	const { text, diff } = renderDiff(sentAs(outcome.previous), sentAs(fields));

	// The row the write PRODUCED, where it produced one, and the row it was
	// addressed to otherwise. `executeCapability` already settled this question
	// for the edit log: an add is named by what it made, because "their Interview
	// Prep" says only which list grew. The two answering it differently is
	// how a result reports a cheat sheet as the page it landed on.
	//
	// It is not cosmetic for a create: `appliedNote` hands the agent an id for its
	// follow-up call, and the addressed target's id is the PROFILE's. An agent
	// told to write version 1 of cheat sheet 1 writes it onto somebody's first
	// cheat sheet.
	const written = outcome.created ?? target;

	// A section has one page for its whole list; a job or an application has one
	// per row, and only the resolved target knows which row. Deliberately the
	// addressed target and not `written`: an activity entry is filed UNDER an
	// application, so its page is that application's and not one keyed by the
	// entry's own id.
	const targeting = targetingFor(capability);
	const page = targeting ? targeting.page(target) : pageFor(capability);

	// How they take it back, which is not the same question for every verb. An
	// edit is undoable from the feed, because only its before-image has what it
	// replaced; a profile add is too, by removing the row it made. A verb with no
	// reverse falls through to the page with the delete button on it — telling an
	// agent to send them to an Undo that is not there is worse than saying
	// nothing, so this reads the registry rather than assuming per verb.
	//
	// And a capability whose write did not change anything anybody reads says so
	// itself: both sentences below would report a version proposed into a
	// timeline as a letter that now says something different. See
	// CapabilityDef.appliedNote.
	const applied = def.appliedNote?.(written, page);
	const note = applied ? say(applied) : null;
	const left = def.leftoverNote?.(outcome.previous) ?? '';
	const leftSaid = left ? `\n\n${say(left)}` : '';
	const undoable = !!def.revert && (def.canRevert?.(outcome.previous) ?? true);
	const reversal =
		note ??
		(undoable
			? `The applicant can undo this from /data/ai-changes (change ${outcome.editId}).`
			: page
				? `They can remove it again from their ${page.name} page (${page.path}).`
				: '');

	// "Applied" and "tell them you made it" are the right words for a write that
	// changed what somebody reads, and the wrong ones for a proposal recorded
	// beside a text nobody has looked at yet. A capability with its own note has
	// already said what happened, and appending the generic closing to it would
	// undo the distinction it was written to draw.
	return ok(
		`${note ? `Recorded on "${written.label}".` : `Applied to "${written.label}".`}\n` +
			(text ? `\n${text}\n` : '') +
			`\n${reversal}${note ? '' : ' Tell them you made it.'}`.replace('  ', ' ') +
			leftSaid +
			staleNote,
		{
			applied: true,
			change_id: outcome.editId,
			undoable,
			target: written.label,
			...(note ? { note } : {}),
			...notesFor(leftSaid, staleNote),
			diff,
			...staleData
		}
	);
}

/**
 * What a result says beyond its data, for the structured half.
 *
 * A request that replaces another, or a write that left a translation stale,
 * is in the data as ids and field names, and what follows from it is a
 * sentence. A client that shows a model the structured half and not the text
 * gave it the ids without the sentence.
 */
function notesFor(...notes: string[]): { notes?: string } {
	const said = notes
		.map((note) => note.trim())
		.filter(Boolean)
		.join('\n');
	return said ? { notes: said } : {};
}

/**
 * What to tell an agent whose change left a translation describing the English
 * it replaced. Empty when it left none.
 */
function staleTranslationNote(stale: string[]): string {
	if (stale.length === 0) return '';

	const languages = [
		...new Set(stale.map((field) => parseTranslationField(field)?.locale ?? ''))
	].filter(Boolean);
	const one = stale.length === 1;

	return (
		`\n\n${stale.map((field) => `"${field}"`).join(', ')} still ${one ? 'holds' : 'hold'} ` +
		`the translation of the old English, and ${one ? 'goes' : 'go'} on printing on their ` +
		`${languageList(languages)} CV. Send ${one ? 'it' : 'them'} with the new wording, or ` +
		`tell them ${one ? 'it needs' : 'they need'} updating.`
	);
}

/**
 * Tap the applicant on the shoulder.
 *
 * Best-effort by design: a notification that fails must not fail the write or
 * the request it describes, both of which are already recorded and already
 * visible in the feed. The row is the record; this is only the prompt to go and
 * look at it.
 *
 * Every message names the *credential* — the name the applicant typed when they
 * connected the app. Nothing an agent says about itself appears here: its
 * rationale is shown on the approval card, where it reads as a claim being
 * weighed, rather than in a notification, where it would read as this
 * application talking.
 */
async function notify(
	key: VerifiedMcpKey,
	opts: { title: string; message: string; link: string }
): Promise<void> {
	try {
		await createNotification({ userId: key.userId, type: 'capability_request', ...opts });
	} catch (e) {
		console.error('[mcp] change recorded but the applicant was not notified', e);
	}
}

/** Plural-aware "request 12" / "requests 12 and 14". */
function requestList(ids: number[]): string {
	const words = ids.map(String);
	const joined =
		words.length > 1 ? `${words.slice(0, -1).join(', ')} and ${words[words.length - 1]}` : words[0];
	return `${ids.length > 1 ? 'requests' : 'request'} ${joined}`;
}

/**
 * What a request did to the ones already waiting, for the agent's result.
 *
 * Replaced: said so it reports one link and not two, and does not tell them to
 * reject a draft that is already gone. Overlapping: said because only one of
 * the two can be applied, and the agent is the one who can explain why.
 */
function revisionNote(
	replaced: number[],
	carried: { id: number; fields: string[] }[],
	overlapping: number[]
): string {
	const notes: string[] = [];
	if (replaced.length > 0) {
		notes.push(
			`This replaces ${requestList(replaced)}, which no longer wait: the applicant ` +
				`sees only this one, and the old link leads here.`
		);
	}
	for (const c of carried) {
		notes.push(
			`It carries forward ${c.fields.join(', ')} from request ${c.id}, which this call ` +
				`did not send; they are in the diff above.`
		);
	}
	if (overlapping.length > 0) {
		notes.push(
			`${requestList(overlapping)} also ${overlapping.length > 1 ? 'change' : 'changes'} ` +
				`some of these fields and ${overlapping.length > 1 ? 'are' : 'is'} still waiting. ` +
				`Once one is applied the other cannot be, because it was written against the ` +
				`old values; tell them which to apply.`
		);
	}
	return notes.length > 0 ? `\n${notes.join('\n')}\n` : '';
}

/** How many waiting ids a new request's result lists before it only counts. */
const WAITING_IDS_SHOWN = 20;

/**
 * Everything still waiting, for the result of a new request.
 *
 * The applicant approves in their own app and nothing tells the agent, so an
 * agent that files several proposals in one conversation tends to keep its own
 * list of them and repeat it as "still waiting" long after they were applied.
 * Every request result therefore carries the queue as it is now: an earlier
 * request missing from it has been decided. It is the whole queue, not only
 * this key's, because the applicant has one queue to work through.
 */
function waitingNote(ids: number[], total: number): string {
	if (total === 0) return '';
	const more = total > ids.length ? `, and ${total - ids.length} older` : '';
	return (
		`\nWaiting on the applicant right now: ${requestList(ids)}${more}. ` +
		`Any earlier request not listed has been decided, so do not report it as ` +
		`waiting. To check again later, call list_pending_changes rather than ` +
		`repeating a list from memory.`
	);
}

function notifyRequest(
	key: VerifiedMcpKey,
	capability: Capability,
	target: CapabilityTarget,
	requestId: number
): Promise<void> {
	return notify(key, {
		title: 'An agent wants to change your profile',
		message: `${key.name} asked to ${CAPABILITIES[capability].title.toLowerCase()} on "${target.label}".`,
		link: requestPath(requestId)
	});
}
