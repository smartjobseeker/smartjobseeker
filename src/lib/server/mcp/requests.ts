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
 * An app that asks again for the same entry, with the same verb, is revising
 * its own request: the applicant asked for different wording, and the new one
 * is the wording. `replacePending` withdraws the old one as `replaced` and
 * points it at the new one, so the applicant reads one card and not a pile of
 * drafts, and approving a draft cannot put back the wording they asked to
 * change. Only requests the new one fully covers are replaced: one that also
 * writes a field the new one leaves alone still asks for something nothing
 * else does.
 */

import { dbDirect as db } from '#lib/server/db/index.ts';
import { and, count, desc, eq, inArray, ne, sql } from 'drizzle-orm';
import { capability_requests } from '#lib/server/db/schema.ts';
import {
	CAPABILITIES,
	executeCapability,
	type Capability,
	type CapabilityActor,
	type CapabilityTarget
} from '#lib/server/ai-chat/capabilities.ts';
import { getEnv } from '#lib/tools/get-env.ts';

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

export async function createRequest(opts: {
	profileId: number;
	source: string;
	mcpKeyId: number | null;
	capability: Capability;
	target: CapabilityTarget;
	fields: Record<string, unknown>;
	previous: Record<string, unknown>;
	rationale: string;
}): Promise<number> {
	const [row] = await db
		.insert(capability_requests)
		.values({
			profile_id: opts.profileId,
			source: opts.source,
			mcp_key_id: opts.mcpKeyId,
			capability: opts.capability,
			target: opts.target,
			fields: opts.fields,
			previous: opts.previous,
			rationale: opts.rationale
		})
		.returning({ id: capability_requests.id });

	return row.id;
}

/**
 * Withdraw what a new request revises, and name what it leaves waiting.
 *
 * Revised: the same app's pending requests for the same verb on the same
 * entry, whose fields the new request all writes too. They become `replaced`,
 * pointing at the new one, and so does anything that pointed at them, so every
 * old link leads to the version still waiting.
 *
 * Overlapping: the same app's pending requests on the same entry and verb that
 * share a field with the new one but write another as well. Those stay, because
 * they still ask for something; the caller says so, since only one of the two
 * can be applied (the second would be written against text the first changed).
 */
export async function replacePending(opts: {
	profileId: number;
	mcpKeyId: number;
	capability: Capability;
	targetId: number;
	fields: Record<string, unknown>;
	by: number;
}): Promise<{ replaced: number[]; overlapping: number[] }> {
	// An add names the list it adds to, not a row: two of them on one profile
	// are two new entries, never a draft and its revision.
	if (opts.capability.startsWith('add_')) return { replaced: [], overlapping: [] };

	const rows = await db
		.select({ id: capability_requests.id, fields: capability_requests.fields })
		.from(capability_requests)
		.where(
			and(
				eq(capability_requests.profile_id, opts.profileId),
				eq(capability_requests.mcp_key_id, opts.mcpKeyId),
				eq(capability_requests.capability, opts.capability),
				eq(capability_requests.status, 'pending'),
				ne(capability_requests.id, opts.by),
				sql`(${capability_requests.target} ->> 'id')::int = ${opts.targetId}`
			)
		);

	const writes = new Set(Object.keys(opts.fields));
	const replaced: number[] = [];
	const overlapping: number[] = [];
	for (const row of rows) {
		const names = Object.keys(row.fields);
		if (names.every((name) => writes.has(name))) replaced.push(row.id);
		else if (names.some((name) => writes.has(name))) overlapping.push(row.id);
	}

	if (replaced.length > 0) {
		await db
			.update(capability_requests)
			.set({ status: 'replaced', decided_at: new Date(), replaced_by: opts.by })
			.where(
				and(
					eq(capability_requests.profile_id, opts.profileId),
					eq(capability_requests.status, 'pending'),
					inArray(capability_requests.id, replaced)
				)
			);
		// Earlier drafts of the ones just replaced follow them to the newest.
		await db
			.update(capability_requests)
			.set({ replaced_by: opts.by })
			.where(
				and(
					eq(capability_requests.profile_id, opts.profileId),
					inArray(capability_requests.replaced_by, replaced)
				)
			);
	}

	return {
		replaced: replaced.sort((a, b) => a - b),
		overlapping: overlapping.sort((a, b) => a - b)
	};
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
	return { ok: true, editId: null };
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
		return {
			ok: false,
			reason: 'failed',
			error: 'That kind of change is no longer supported.'
		};
	}

	if (CAPABILITIES[capability].irreversible && !options.confirmedDelete) {
		await release(requestId);
		return {
			ok: false,
			reason: 'unconfirmed',
			error: 'Deleting cannot be undone, so it needs your confirmation first.'
		};
	}

	// `mcp` and not `approval`: the surface that asked is the fact worth
	// recording, and every row in this table was approved by a person — that is
	// what the table is for. A source of `approval` would erase the only
	// distinction the column exists to draw.
	//
	// `expected` is what the card was drawn from. A request written against text
	// that has changed since is refused rather than applied over the change.
	const outcome = await executeCapability(capability, row.target, actor, row.fields, 'mcp', {
		expected: row.previous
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

	return { ok: true, editId: outcome.editId };
}

async function release(requestId: number): Promise<void> {
	await db
		.update(capability_requests)
		.set({ status: 'pending', decided_at: null })
		.where(eq(capability_requests.id, requestId));
}
