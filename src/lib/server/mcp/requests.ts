/**
 * Changes an agent asked for and a person decides on.
 *
 * The counterpart to `edit-log.ts`: that records writes that happened, this
 * records writes that were requested. HTTP-free for the same reason — the feed
 * page is one caller and the MCP router is another, and neither should be the
 * place the rules live.
 *
 * ## Approving is not a second write path
 *
 * `approveRequest` calls `executeCapability`, exactly as the chat's Apply button
 * does. So an approved request re-authorizes, re-coerces and re-validates
 * against a fresh read, lands in `capability_edits`, and is undoable from the
 * same feed as everything else. Nothing stored here is trusted on the way back
 * out: `fields` came from a model, through a client we do not control, and it
 * may have been sitting in this table for a week.
 *
 * ## Why there is no expiry
 *
 * A request that expires silently is a request the applicant never answered and
 * was never told about. Staleness is handled where it actually matters — at
 * approval, which refuses a request whose `previous` no longer matches the row
 * (see `changedSince`) — rather than by deleting the evidence on a timer.
 *
 * ## One request per thing asked for
 *
 * A request for the same entry, with the same verb, as one already waiting is
 * a revision of it, whichever app asked: the applicant wanted other wording,
 * and the new one is the wording. `createRequest` folds the waiting ones into
 * it and withdraws them as `replaced`, pointing at the new one, so the
 * applicant reads one card and not a pile of drafts, and approving a draft
 * cannot put back the wording they asked to change. A field only the older
 * request wrote travels into the new one rather than being lost.
 *
 * ## A request holds on to the parent it named
 *
 * A request to add something under a parent row names that row by its label,
 * and a label is what the applicant edits. Approving a rename first used to
 * leave every addition waiting under the old name pointing at nothing. So the
 * row the name meant is kept on the request's target (`parentId`), and
 * `settle` names it as it is called now before anything is checked or written.
 *
 * ## A request that can no longer be applied says so
 *
 * `requestStanding` asks, for a request on the page, the question approval
 * would ask: would this be refused? One whose row is gone, whose text has
 * changed, or whose entry already exists gets a card that says why and offers
 * Discard only.
 */

import { dbDirect as db } from '#lib/server/db/index.ts';
import { and, count, desc, eq, inArray, sql } from 'drizzle-orm';
import { capability_requests } from '#lib/server/db/schema.ts';
import {
	CAPABILITIES,
	changedSince,
	executeCapability,
	writeRefusal,
	type Capability,
	type CapabilityActor,
	type CapabilityTarget
} from '#lib/server/ai-chat/capabilities.ts';
import { getEnv } from '#lib/tools/get-env.ts';
import { markReadByLinks } from '#lib/server/notifications.ts';

export type RequestStatus = 'pending' | 'approved' | 'rejected' | 'replaced';

export interface CapabilityRequest {
	id: number;
	capability: Capability;
	title: string;
	source: string;
	target: CapabilityTarget;
	fields: Record<string, unknown>;
	previous: Record<string, unknown>;
	/** The agent's own words. Untrusted text authored outside this application. */
	rationale: string;
	status: RequestStatus;
	createdAt: Date;
	decidedAt: Date | null;
	editId: number | null;
	/** The request that took this one's place, when it was `replaced`. */
	replacedBy: number | null;
}

/** Where the applicant goes to decide. Absolute path, for a link an agent hands over. */
export function requestPath(id: number): string {
	return `/data/ai-changes#request-${id}`;
}

/**
 * The same place, absolute, for an agent that is not in a browser.
 *
 * `requestPath` stays relative because that is what an in-app notification
 * needs — it navigates inside the app someone is already looking at. An MCP
 * client is somewhere else entirely, often a chat window, where "/data/ai-
 * changes#request-77" is not a link and cannot be made into one. Telling
 * someone their change is waiting and handing them a string they have to
 * reassemble against a hostname they may not know is a worse answer than not
 * telling them.
 *
 * Same host as the upload endpoint hands out, and the same one better-auth
 * already treats as this app's address.
 */
export function requestUrl(id: number): string {
	const base = getEnv('SJS_APP_URL_HOST', 'http://localhost:5173').replace(/\/$/, '');
	return `${base}${requestPath(id)}`;
}

/** What filing a request did, for the agent's result. */
export interface FiledRequest {
	id: number;
	/** Pending requests on the same entry and verb that this one took the place of. */
	replaced: number[];
	/** Of those, the ones whose fields it carries forward, and which fields. */
	carried: { id: number; fields: string[] }[];
	/**
	 * Whether any of `replaced` was asked for by another app. A revision by the
	 * same app is not news to the applicant; another app's taking its place is.
	 */
	replacedOtherApps: boolean;
	/** Pending requests it could not fold in: see `foldsInto`. */
	overlapping: number[];
	/** What the request asks for, folded fields included. */
	fields: Record<string, unknown>;
	previous: Record<string, unknown>;
}

/** The pile is full, and the request would have come on top of it. */
export class TooManyWaiting extends Error {}

/**
 * File a request, folding in what is already waiting on the same entry.
 *
 * One entry, one verb, one card. Before this, a revision replaced only the same
 * app's drafts, and only when it rewrote every field they did: a second agent's
 * proposal, or a revision of one field of a two-field draft, sat beside the
 * new one as a second card, and approving either made the other stale.
 *
 * So the new request takes every pending request for the same verb on the same
 * entry, from any app, and becomes the one card. A field it writes itself, or
 * was sent and left as it is, is its answer. A field only an earlier request
 * writes is carried forward with that request's before-value, as long as the
 * entry still holds that value: carrying a stale one would make the whole card
 * refuse at approval. The earlier requests become `replaced` and point here,
 * as do their own drafts, so every old link leads to the card that waits.
 *
 * Folding needs fields that are a patch. A capability whose fields are one
 * state (`writesOneState`) or whose before-image is not its fields
 * (`beforeImage`) keeps the older rule: it replaces what it fully covers, and
 * names what it overlaps. One that says otherwise has `waitingRequests`.
 */
export async function createRequest(opts: {
	profileId: number;
	source: string;
	mcpKeyId: number | null;
	capability: Capability;
	target: CapabilityTarget;
	fields: Record<string, unknown>;
	previous: Record<string, unknown>;
	rationale: string;
	/** Every field the caller sent, including those it left as they are. */
	asked: string[];
	/** The entry as it is now, to tell whether a carried field still applies. */
	current: Record<string, unknown>;
	/** Refuse with `TooManyWaiting` at this many, unless it takes another's place. */
	maxWaiting?: number;
}): Promise<FiledRequest> {
	// The parent row the fields name, kept by id beside the name. Asked here,
	// when the request is made, because that is the one moment the name is known
	// to mean exactly one row: the caller's `validate` has just passed it.
	const parentId =
		(await CAPABILITIES[opts.capability]?.parent?.resolve(opts.fields, {
			profileId: opts.profileId,
			isStaff: false
		})) ?? null;

	const waiting = await pendingOnEntry(
		opts.profileId,
		opts.capability,
		opts.target.id,
		opts.fields
	);
	const fold = foldsInto(opts.capability)
		? foldWaiting(opts, waiting)
		: CAPABILITIES[opts.capability]?.waitingRequests === 'replace'
			? { ...NOTHING_FOLDED, replaced: waiting.map((request) => request.id) }
			: coverWaiting(opts.fields, waiting);

	if (
		opts.maxWaiting !== undefined &&
		fold.replaced.length === 0 &&
		(await countRequests(opts.profileId)) >= opts.maxWaiting
	) {
		throw new TooManyWaiting();
	}

	const fields = { ...fold.fields, ...opts.fields };
	const previous = { ...fold.previous, ...opts.previous };
	const rationale = [
		opts.rationale,
		...fold.carried.map(
			(c) =>
				`Carried over from request ${c.id}: ${waiting.find((w) => w.id === c.id)?.rationale ?? ''}`
		)
	]
		.join('\n\n')
		// A reason carried over brings what it carried itself, once per revision.
		.slice(0, CARRIED_RATIONALE_MAX);

	const [row] = await db
		.insert(capability_requests)
		.values({
			profile_id: opts.profileId,
			source: opts.source,
			mcp_key_id: opts.mcpKeyId,
			capability: opts.capability,
			target: parentId === null ? opts.target : { ...opts.target, parentId },
			fields,
			previous,
			rationale
		})
		.returning({ id: capability_requests.id });

	await markReplaced(opts.profileId, fold.replaced, row.id);

	return {
		id: row.id,
		replaced: fold.replaced,
		replacedOtherApps: waiting.some(
			(w) => fold.replaced.includes(w.id) && w.mcpKeyId !== opts.mcpKeyId
		),
		carried: fold.carried,
		overlapping: fold.overlapping,
		fields,
		previous
	};
}

/** The longest reason stored, with those of the requests folded into it. */
const CARRIED_RATIONALE_MAX = 8000;

interface WaitingRequest {
	id: number;
	mcpKeyId: number | null;
	fields: Record<string, unknown>;
	previous: Record<string, unknown>;
	rationale: string;
}

interface Fold {
	replaced: number[];
	carried: { id: number; fields: string[] }[];
	overlapping: number[];
	fields: Record<string, unknown>;
	previous: Record<string, unknown>;
}

/** Whether a capability's fields are a patch that two requests can be merged by. */
function foldsInto(capability: Capability): boolean {
	const def = CAPABILITIES[capability];
	if (!def) return false;
	if (def.revisesWaiting) return true;
	return def.waitingRequests
		? def.waitingRequests === 'merge'
		: !def.beforeImage && !def.writesOneState;
}

const NOTHING_FOLDED: Fold = {
	replaced: [],
	carried: [],
	overlapping: [],
	fields: {},
	previous: {}
};

/**
 * The pending requests for this verb on this entry, oldest first, from any app.
 *
 * An add names the list it adds to, not a row: two of them on one profile are
 * two new entries, never a draft and its revision. Two exceptions: a version of
 * a text names the text, and an add that can tell it is the same new entry
 * says so (`revisesWaiting`).
 */
async function pendingOnEntry(
	profileId: number,
	capability: Capability,
	targetId: number,
	fields: Record<string, unknown>
): Promise<WaitingRequest[]> {
	const def = CAPABILITIES[capability];
	const revises = def?.revisesWaiting;
	const namesRow = def?.waitingRequests === 'replace';
	if (capability.startsWith('add_') && !namesRow && !revises) return [];

	const rows = await db
		.select({
			id: capability_requests.id,
			mcpKeyId: capability_requests.mcp_key_id,
			fields: capability_requests.fields,
			previous: capability_requests.previous,
			rationale: capability_requests.rationale
		})
		.from(capability_requests)
		.where(
			and(
				eq(capability_requests.profile_id, profileId),
				eq(capability_requests.capability, capability),
				eq(capability_requests.status, 'pending'),
				sql`(${capability_requests.target} ->> 'id')::int = ${targetId}`
			)
		);

	return (rows as WaitingRequest[])
		.filter((request) => !revises || revises(fields, request.fields))
		.sort((a, b) => a.id - b.id);
}

/** Every waiting request is folded in; its fields the new one does not answer travel with it. */
function foldWaiting(
	opts: { capability: Capability; asked: string[]; current: Record<string, unknown> },
	waiting: WaitingRequest[]
): Fold {
	const asked = new Set(opts.asked);
	const fold: Fold = { replaced: [], carried: [], overlapping: [], fields: {}, previous: {} };

	for (const request of waiting) {
		fold.replaced.push(request.id);
		const names = Object.keys(request.fields).filter(
			(name) =>
				!asked.has(name) &&
				// This field alone on both sides: a guarded one that only the current
				// values have would count as changed.
				changedSince(
					opts.capability,
					{ [name]: request.previous[name] },
					{ [name]: opts.current[name] }
				).length === 0
		);
		for (const name of names) {
			fold.fields[name] = request.fields[name];
			fold.previous[name] = request.previous[name];
		}
		if (names.length > 0) fold.carried.push({ id: request.id, fields: names });
	}

	return fold;
}

/** The older rule: replace what the new request fully covers, name what it overlaps. */
function coverWaiting(fields: Record<string, unknown>, waiting: WaitingRequest[]): Fold {
	const writes = new Set(Object.keys(fields));
	const fold: Fold = { replaced: [], carried: [], overlapping: [], fields: {}, previous: {} };

	for (const request of waiting) {
		const names = Object.keys(request.fields);
		if (names.every((name) => writes.has(name))) fold.replaced.push(request.id);
		else if (names.some((name) => writes.has(name))) fold.overlapping.push(request.id);
	}

	return fold;
}

/** Withdraw these in favour of `by`, and point their own earlier drafts there too. */
async function markReplaced(profileId: number, replaced: number[], by: number): Promise<void> {
	if (replaced.length === 0) return;

	await db
		.update(capability_requests)
		.set({ status: 'replaced', decided_at: new Date(), replaced_by: by })
		.where(
			and(
				eq(capability_requests.profile_id, profileId),
				eq(capability_requests.status, 'pending'),
				inArray(capability_requests.id, replaced)
			)
		);
	// Earlier drafts of the ones just replaced follow them to the newest.
	await db
		.update(capability_requests)
		.set({ replaced_by: by })
		.where(
			and(
				eq(capability_requests.profile_id, profileId),
				inArray(capability_requests.replaced_by, replaced)
			)
		);
}

/**
 * The earlier drafts of each of these requests, oldest first: what the page
 * lists on a card as what it replaced, and the ids an old link arrives with.
 */
export async function readReplaced(
	profileId: number,
	requestIds: number[]
): Promise<Map<number, number[]>> {
	if (requestIds.length === 0) return new Map();

	const rows = await db
		.select({ id: capability_requests.id, replacedBy: capability_requests.replaced_by })
		.from(capability_requests)
		.where(
			and(
				eq(capability_requests.profile_id, profileId),
				eq(capability_requests.status, 'replaced'),
				inArray(capability_requests.replaced_by, requestIds)
			)
		)
		.orderBy(capability_requests.id);

	const drafts = new Map<number, number[]>();
	for (const row of rows) {
		if (row.replacedBy === null) continue;
		drafts.set(row.replacedBy, [...(drafts.get(row.replacedBy) ?? []), row.id]);
	}
	return drafts;
}

function toRequest(row: typeof capability_requests.$inferSelect): CapabilityRequest {
	const capability = row.capability as Capability;
	return {
		id: row.id,
		capability,
		// Same fallback as the edit log, for the same reason: a capability can leave
		// the registry while its history stays, and a feed that crashed on one would
		// be worse than one printing a raw name.
		title: CAPABILITIES[capability]?.title ?? capability,
		source: row.source,
		target: row.target,
		fields: row.fields,
		previous: row.previous,
		rationale: row.rationale,
		status: row.status as RequestStatus,
		createdAt: row.date_created,
		decidedAt: row.decided_at,
		editId: row.edit_id,
		replacedBy: row.replaced_by
	};
}

export async function readRequests(
	profileId: number,
	statuses: RequestStatus[] = ['pending'],
	limit = 100
): Promise<CapabilityRequest[]> {
	if (statuses.length === 0) return [];

	const rows = await db
		.select()
		.from(capability_requests)
		.where(
			and(
				eq(capability_requests.profile_id, profileId),
				inArray(capability_requests.status, statuses)
			)
		)
		.orderBy(desc(capability_requests.date_created), desc(capability_requests.id))
		.limit(limit);

	return rows.map(toRequest);
}

/**
 * Which request produced each of these changes, for the ones that came from a
 * request at all.
 *
 * The link is `edit_id`, written when a request is approved. Read backwards
 * here because the changes feed has the edits and wants the request: an entry
 * that says only "Change 1110" cannot tell the applicant it is the thing they
 * approved as request 110, and the two ids run on separate sequences, so their
 * numbers being close is luck rather than a correspondence they can rely on.
 *
 * Keyed by edit rather than by request because one request makes at most one
 * edit, and the caller is holding edits.
 */
export async function requestIdsByEdit(
	profileId: number,
	editIds: number[]
): Promise<Map<number, number>> {
	if (editIds.length === 0) return new Map();

	const rows = await db
		.select({ id: capability_requests.id, editId: capability_requests.edit_id })
		.from(capability_requests)
		.where(
			and(
				eq(capability_requests.profile_id, profileId),
				inArray(capability_requests.edit_id, editIds)
			)
		);

	return new Map(
		rows
			.filter((row): row is { id: number; editId: number } => row.editId !== null)
			.map((row) => [row.editId, row.id])
	);
}

/**
 * The ids of the newest pending requests, and nothing else.
 *
 * For the result of a new request, which reports the whole queue as it stands
 * so the agent never has to remember it. `readRequests` would do, but it reads
 * every field of every row, and a waiting description can run to thousands of
 * characters that this caller drops.
 */
export async function pendingRequestIds(profileId: number, limit = 20): Promise<number[]> {
	const rows = await db
		.select({ id: capability_requests.id })
		.from(capability_requests)
		.where(
			and(eq(capability_requests.profile_id, profileId), eq(capability_requests.status, 'pending'))
		)
		.orderBy(desc(capability_requests.date_created), desc(capability_requests.id))
		.limit(limit);

	return rows.map((row) => row.id);
}

/**
 * How many there are, as opposed to how many were returned.
 *
 * Only worth a query because of what `list_pending_changes` promises. That tool
 * exists to stop an agent asking twice for the same thing, and a page of it that
 * did not say how much it left out would cause exactly that: everything past the
 * page reads as never having been asked for, and gets asked for again. The count
 * is what makes a truncated page safe to act on.
 */
export async function countRequests(
	profileId: number,
	statuses: RequestStatus[] = ['pending']
): Promise<number> {
	if (statuses.length === 0) return 0;

	const [row] = await db
		.select({ value: count() })
		.from(capability_requests)
		.where(
			and(
				eq(capability_requests.profile_id, profileId),
				inArray(capability_requests.status, statuses)
			)
		);

	return Number(row?.value ?? 0);
}

export type DecisionRefusal = 'not_found' | 'already_decided' | 'failed' | 'unconfirmed' | 'stale';

export type DecisionOutcome =
	{ ok: true; editId: number | null } | { ok: false; reason: DecisionRefusal; error: string };

const UNSUPPORTED = 'That kind of change is no longer supported.';

/**
 * A stored request as it reads today: its target without the parent id that
 * rode on it, and its fields with that parent named as the row is called now.
 *
 * The target loses the id because it goes on to `executeCapability`, which logs
 * the target of an edit as the history's own. Unchanged for a request that
 * holds no parent, which is every one made before requests did.
 */
async function settle(
	capability: Capability,
	stored: CapabilityTarget,
	fields: Record<string, unknown>,
	actor: CapabilityActor
): Promise<
	| { ok: true; target: CapabilityTarget; fields: Record<string, unknown> }
	| { ok: false; error: string }
> {
	const { parentId, ...target } = stored;
	const parent = CAPABILITIES[capability]?.parent;
	if (parentId === undefined || !parent) return { ok: true, target, fields };

	const followed = await parent.follow(fields, parentId, actor);
	return followed.ok ? { ok: true, target, fields: followed.fields } : followed;
}

export interface RequestStanding {
	/**
	 * What approving would write: the fields as asked for, with the parent they
	 * name called what that row is called now. The card is drawn from these, so
	 * it says where the entry will land rather than where it would have.
	 */
	fields: Record<string, unknown>;
	/**
	 * Why approving would be refused right now, or null when it would go
	 * through. `moved` names the fields that changed under a request written
	 * against an earlier version, and is empty for every other reason.
	 */
	refusal: { error: string; moved: string[] } | null;
}

/**
 * Where a waiting request stands, for the page to say before anyone presses
 * Apply. The same steps approval takes, without the claim and without the
 * write: `settle`, then everything `executeCapability` asks first.
 *
 * A delete's missing confirmation is not a refusal here. The page asks for it
 * as the second step of approving one.
 *
 * A read that throws says nothing about the request, so it is reported as
 * standing and left for approval to answer: one request that cannot be read
 * must not take the page down with it.
 */
export async function requestStanding(
	request: Pick<CapabilityRequest, 'id' | 'capability' | 'target' | 'fields' | 'previous'>,
	actor: CapabilityActor
): Promise<RequestStanding> {
	const { capability, fields } = request;
	if (!CAPABILITIES[capability]) return { fields, refusal: { error: UNSUPPORTED, moved: [] } };

	try {
		const settled = await settle(capability, request.target, fields, actor);
		if (!settled.ok) return { fields, refusal: { error: settled.error, moved: [] } };

		const refusal = await writeRefusal(
			capability,
			settled.target,
			actor,
			settled.fields,
			request.previous
		);
		return {
			fields: settled.fields,
			refusal: refusal ? { error: refusal.error, moved: refusal.moved } : null
		};
	} catch (e) {
		console.error(`[requests] could not tell where request ${request.id} stands`, e);
		return { fields, refusal: null };
	}
}

/**
 * Claim a pending request, so two clicks cannot both act on it.
 *
 * The status moves first and conditionally, before anything is written. A
 * request that was already decided updates nothing and the second caller is
 * told so — which is the same shape `revertEdit` uses, and for the same reason:
 * the alternative is a double write that both callers are told succeeded.
 */
async function claim(
	requestId: number,
	profileId: number,
	status: Exclude<RequestStatus, 'pending'>
): Promise<typeof capability_requests.$inferSelect | null> {
	const [row] = await db
		.update(capability_requests)
		.set({ status, decided_at: new Date() })
		.where(
			and(
				eq(capability_requests.id, requestId),
				eq(capability_requests.profile_id, profileId),
				eq(capability_requests.status, 'pending')
			)
		)
		.returning();

	return row ?? null;
}

export async function rejectRequest(
	requestId: number,
	actor: CapabilityActor
): Promise<DecisionOutcome> {
	const row = await claim(requestId, actor.profileId, 'rejected');
	if (!row) {
		return {
			ok: false,
			reason: 'already_decided',
			error: 'That request is no longer waiting for a decision.'
		};
	}
	await settleNotifications(actor.profileId, requestId);
	return { ok: true, editId: null };
}

/**
 * Mark read the notification that asked the applicant to decide this request,
 * once they have.
 *
 * The drafts it replaced count too: a revision sends no notification of its
 * own (see `runWrite` in `call.ts`), so the one waiting in the bell names the first
 * draft, and it is answered when the version that replaced it is.
 *
 * Best-effort, like sending it was: the decision is made and recorded, and a
 * badge left on is not a reason to report it as failed.
 */
async function settleNotifications(profileId: number, requestId: number): Promise<void> {
	try {
		const drafts = (await readReplaced(profileId, [requestId])).get(requestId) ?? [];
		await markReadByLinks(
			profileId,
			'capability_request',
			[requestId, ...drafts].map((id) => requestPath(id))
		);
	} catch (e) {
		console.error('[mcp] request decided but its notification was left unread', e);
	}
}

/**
 * Do what was asked, through the ordinary write path.
 *
 * On a refusal the request goes back to pending rather than staying claimed.
 * That includes `stale`: the page marks it as written against an earlier
 * version, and Discard is what is left to do with it.
 * The alternative is a change the applicant approved, that did not happen, and
 * that they can no longer approve — which reads from the feed as though it
 * went through.
 *
 * A delete (any `irreversible` capability) also needs `confirmedDelete`: the
 * second step of approving one, the confirmation that says it cannot be undone.
 * Checked here rather than only drawn on the page, so the rule that approving a
 * delete is never one click holds for a stale page and a hand-made form alike.
 */
export async function approveRequest(
	requestId: number,
	actor: CapabilityActor,
	options: { confirmedDelete?: boolean } = {}
): Promise<DecisionOutcome> {
	const row = await claim(requestId, actor.profileId, 'approved');
	if (!row) {
		return {
			ok: false,
			reason: 'already_decided',
			error: 'That request is no longer waiting for a decision.'
		};
	}

	const capability = row.capability as Capability;
	if (!CAPABILITIES[capability]) {
		await release(requestId);
		return { ok: false, reason: 'failed', error: UNSUPPORTED };
	}

	if (CAPABILITIES[capability].irreversible && !options.confirmedDelete) {
		await release(requestId);
		return {
			ok: false,
			reason: 'unconfirmed',
			error: 'Deleting cannot be undone, so it needs your confirmation first.'
		};
	}

	// The parent it named, as that row is called now. Refused when the row is
	// gone, since there is nothing left to put the entry under. Nothing has been
	// written yet, so a read that throws here puts the request back as well.
	const settled = await settle(capability, row.target, row.fields, actor).catch(
		async (e: unknown) => {
			await release(requestId);
			throw e;
		}
	);
	if (!settled.ok) {
		await release(requestId);
		return { ok: false, reason: 'failed', error: settled.error };
	}

	// `mcp` and not `approval`: the surface that asked is the fact worth
	// recording, and every row in this table was approved by a person — that is
	// what the table is for. A source of `approval` would erase the only
	// distinction the column exists to draw.
	//
	// `expected` is what the card was drawn from. A request written against text
	// that has changed since is refused rather than applied over the change.
	const outcome = await executeCapability(
		capability,
		settled.target,
		actor,
		settled.fields,
		'mcp',
		{ expected: row.previous }
	).catch(async (e: unknown) => {
		// A write that broke off is no decision either. The error is what the
		// caller has to hear, also when putting the request back fails with it.
		await release(requestId).catch((r: unknown) =>
			console.error(`[requests] ${requestId} failed and is still marked approved`, r)
		);
		throw e;
	});

	if (!outcome.ok) {
		await release(requestId);
		return {
			ok: false,
			reason: outcome.reason === 'stale' ? 'stale' : 'failed',
			error: outcome.error
		};
	}

	await db
		.update(capability_requests)
		.set({ edit_id: outcome.editId })
		.where(eq(capability_requests.id, requestId));

	await settleNotifications(actor.profileId, requestId);
	return { ok: true, editId: outcome.editId };
}

async function release(requestId: number): Promise<void> {
	await db
		.update(capability_requests)
		.set({ status: 'pending', decided_at: null })
		.where(eq(capability_requests.id, requestId));
}
