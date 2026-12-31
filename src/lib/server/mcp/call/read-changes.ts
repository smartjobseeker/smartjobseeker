/**
 * Reading what was changed, and what waits for approval.
 */
import {
	CAPABILITIES,
	describeProposalChanges,
	type CapabilityActor,
	type ProposedChange
} from '#lib/server/ai-chat/capabilities.ts';
import { describeChangeLines } from '#lib/server/ai-chat/proposal-summary.ts';
import { readEditLog } from '#lib/server/ai-chat/edit-log.ts';
import { countRequests, readRequests, requestStanding, requestUrl } from '../requests';
import { type Args, type ReadActor, type ToolResult, argInt, ok } from './result';

export async function listChanges(args: Args, key: ReadActor): Promise<ToolResult> {
	const requested = argInt(args, 'limit') ?? 20;
	const entries = await readEditLog(key.profileId, Math.min(Math.max(requested, 1), 50), {
		forAgent: true
	});

	const changes = entries.map((e) => ({
		change_id: e.id,
		capability: e.capability,
		made_by: e.source,
		target: e.target.label,
		// What came of it, where one change did several things and some can fail.
		...(e.target.report ? { result: e.target.report } : {}),
		fields: e.fields,
		replaced: e.previous,
		undone: e.revertedAt !== null,
		// Why an undo would be refused: a later change wrote the same fields of the
		// same row, so this one has to wait for it. There is no undo tool here —
		// this is so an agent asked to roll something back can say which change the
		// applicant has to take back first, rather than that it cannot be done.
		undo_blocked_by: e.supersededBy,
		at: e.createdAt.toISOString()
	}));

	if (changes.length === 0) return ok('Nothing has been changed on this profile yet.', { changes });

	return ok(
		changes
			.map(
				(c) =>
					`- ${c.at} ${c.capability} on "${c.target}" via ${c.made_by}` +
					(c.undone ? ' (since undone)' : '') +
					(c.result ? `\n    ${c.result.replace(/\n/g, '\n    ')}` : '')
			)
			.join('\n'),
		{ changes }
	);
}

/**
 * How much of a replaced value the queue shows before it points at the card.
 *
 * A list is for deciding what to look at, not for reading a rewrite in full —
 * one of these can be a 3,000-character description, and twenty of those is a
 * response nobody reads. Cut values SAY they were cut and give the true length,
 * so an excerpt is never mistaken for the whole change; the card at `review_at`
 * has both sides entire.
 */
const PENDING_VALUE_CHARS = 200;

function excerpt(value: string): string {
	return value.length > PENDING_VALUE_CHARS
		? `${value.slice(0, PENDING_VALUE_CHARS)}… (${value.length} characters in total)`
		: value;
}

function excerptChange({ pictures: _pictures, ...change }: ProposedChange): ProposedChange {
	// Without its pictures: their links are this app's own pages, for a person
	// looking at the card, and the names in `from` and `to` already say which.
	return { ...change, from: excerpt(change.from), to: excerpt(change.to) };
}

/**
 * The queue, in enough detail to be answered rather than only counted.
 *
 * It used to carry the capability, the target and the proposed `fields` — the
 * new value with nothing to compare it against, and not a word of why. That is
 * enough for the one thing this tool's contract asks of an agent ("if something
 * you asked for is still pending, say so and move on") and useless for the
 * person, who cannot decide from a list that never says what a change replaces.
 *
 * So it carries the same diff the approval card renders, through the same
 * function, plus the rationale. The rationale is NOT excerpted: it is the one
 * field written to be read by whoever decides, and cutting it would hide the
 * argument while showing the claim.
 */
export async function listPendingChanges(args: Args, key: ReadActor): Promise<ToolResult> {
	const requested = argInt(args, 'limit') ?? 20;
	const limit = Math.min(Math.max(requested, 1), 50);

	const [pending, total] = await Promise.all([
		readRequests(key.profileId, ['pending'], limit),
		countRequests(key.profileId, ['pending'])
	]);

	// Where each one stands, asked the way the approval page asks it. Told only
	// that a request is waiting, an agent goes on saying so about one that can
	// never be applied (its entry was deleted, its text changed underneath it)
	// and never asks again for what it wanted.
	const actor: CapabilityActor = { profileId: key.profileId, isStaff: false };
	const standing = await Promise.all(pending.map((r) => requestStanding(r, actor)));

	const requests = pending.map((r, i) => {
		// Same fallback as `toRequest`, and for the same reason: a capability can
		// leave the registry while a request naming it is still sitting in this
		// queue. Rendering a raw name beats a read tool that throws on one stale
		// row and takes the other thirty-seven with it.
		const known = r.capability in CAPABILITIES;
		// From the fields as approval would write them, so an entry filed under a
		// parent that was renamed since reads under the name it has now.
		const changes = known
			? describeProposalChanges(r.capability, standing[i].fields, r.previous)
			: [];
		return {
			request_id: r.id,
			capability: r.capability,
			title: known ? CAPABILITIES[r.capability].title : r.capability,
			supported: known,
			// Why approving it would be refused right now, or null when it would go
			// through. The applicant's page shows the same reason and offers Discard
			// only.
			blocked: standing[i].refusal?.error ?? null,
			target: r.target.label,
			rationale: r.rationale,
			// The structured half is excerpted because it is bulk — twenty requests
			// carrying two full descriptions each is a payload nobody asked for. The
			// text half below reads the same changes unexcerpted, so what a person
			// is shown is a diff rather than the first 200 characters twice.
			changes: changes.map(excerptChange),
			lines: changes.flatMap(describeChangeLines),
			asked_at: r.createdAt.toISOString(),
			review_at: requestUrl(r.id)
		};
	});

	if (total === 0) return ok('Nothing is waiting for approval.', { requests, total });

	// Say what was left out rather than only what was shown. A queue only the
	// applicant can drain outlives the agent reading it, and an unmentioned
	// remainder reads as "never asked for" — which is how you get a second
	// request for something already sitting in the list.
	const withheld = total - requests.length;
	const heading =
		withheld > 0
			? `${total} waiting on the applicant, ${requests.length} shown ` +
				`(raise "limit" up to 50 to see more of the remaining ${withheld}):`
			: `${total} waiting on the applicant:`;

	const lines = requests.map((r) => {
		// A verb whose whole proposal is naming a row has no field to diff — see
		// describeProposalChanges. Saying so beats printing an empty list, and a
		// request this build can no longer apply has to say that instead.
		const changes = !r.supported
			? '\n    (this kind of change is no longer supported — it can only be rejected)'
			: r.lines.length > 0
				? r.lines.map((line) => `\n    ${line}`).join('')
				: '\n    (no fields — naming the entry is the whole change)';
		// After the diff, so what was asked for is still readable: that is what an
		// agent asks again with.
		const blocked =
			r.supported && r.blocked
				? `\n    (can no longer be applied, so they can only discard it: ${r.blocked})`
				: '';
		return (
			`- [${r.request_id}] ${r.title} on "${r.target}"\n` +
			`    why: ${r.rationale}${changes}${blocked}`
		);
	});

	return ok(`${heading}\n\n${lines.join('\n')}`, {
		requests: requests.map((r) => {
			const rest: Partial<typeof r> = { ...r };
			delete rest.lines;
			return rest;
		}),
		total
	});
}
