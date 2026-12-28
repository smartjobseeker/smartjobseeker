import type { Actions, PageServerLoad } from './$types';
import { fail, redirect } from '@sveltejs/kit';
import { getSelectedProfileId } from '../../profile/utils';
import { CAPABILITIES, describeProposalChanges } from '#lib/server/ai-chat/capabilities.ts';
import { labelFor } from '#lib/server/ai-chat/field-changes.ts';
import { describeLoggedChange, readEditLog, revertEdit } from '#lib/server/ai-chat/edit-log.ts';
import {
	approveRequest,
	readReplaced,
	readRequests,
	rejectRequest,
	requestIdsByEdit,
	requestStanding
} from '#lib/server/mcp/requests.ts';
import { APPLICATION_COLLECTION, targetingFor } from '#lib/server/mcp/entities.ts';
import type { Capability, CapabilityActor } from '#lib/server/ai-chat/capabilities.ts';
import { PROFILE_RESOURCES, type ProfileResourceName } from '#lib/server/profile/resources.ts';
import { rowPagePath } from '#lib/server/profile/row-page.ts';
import { DIRECTIVES_PAGE } from '#lib/server/ai-chat/directive-capability.ts';
import { deletedWithChange } from '#lib/server/ai-chat/delete-capabilities.ts';

/**
 * Where an entry of a given kind can be put right by hand.
 *
 * The feed's answer to a change it cannot undo — a verb with no revert at all,
 * or one whose undo the registry refused. The honest response is the same one
 * the assistant gives for a section it cannot reach from a page: name the page
 * and send them there.
 *
 * Two registries again, because two things write here: a profile section names
 * its own page, and a job or an application names the list it lives on. Only
 * the second needed adding — `add_activity_record` was the one verb in the feed
 * whose fallback answer was nothing at all.
 */
function pageOf(capability: string): { name: string; path: string } | null {
	// A profile-wide set with a page and no section, which neither registry below
	// can place.
	if (capability === 'edit_directives') return DIRECTIVES_PAGE;
	// Makes an application rather than naming one, so it has no targeting to ask.
	if (capability === 'add_application') return APPLICATION_COLLECTION;
	const resource = capability.slice(capability.indexOf('_') + 1) as ProfileResourceName;
	return (
		PROFILE_RESOURCES[resource]?.page ?? targetingFor(capability as Capability)?.collection ?? null
	);
}

function pageFor(capability: string): string | null {
	return pageOf(capability)?.name ?? null;
}

/**
 * Where to open the thing a change was about.
 *
 * The row's own page wherever there is one, and the list it lives on
 * otherwise. A text's is in the log already: a verb that resolves its target
 * through `entities.ts` gets a `path` on it, which is how a cover letter's URL
 * survives — it is `/applications/{application}/texts/{id}`, and only whoever
 * read the row knew the first half. A job and an application are a template
 * away from their id. A profile row's is looked up, because a role project's
 * page is under its role and the log holds only the project.
 *
 * Offered on every entry rather than only the ones with no undo. "Take me to
 * it" is the question a history gets asked most, and it is no less the question
 * for a change that also has an Undo button. On a request it comes first:
 * whether a rewrite fits is judged beside the text around it.
 *
 * `applied`, because an add's target changes meaning when it happens. Asked
 * for, it is what the add was addressed to: the profile, or the application a
 * record is filed under. Applied, it is the row the add made (see
 * `executeCapability`), and only a text's carries a path. A reorder names the
 * profile either way, so one that moved a single group opens on that group's
 * page instead, found through a row it moved (see `movedGroup`).
 */
async function linkFor(
	change: {
		capability: string;
		target: { id: number; label: string; path?: string };
		previous: Record<string, unknown>;
		applied: boolean;
	},
	actor: CapabilityActor
): Promise<string | null> {
	const { capability, target, applied } = change;
	if (target.path) return target.path;

	// Applied, its target is the application it made. Built here and not logged
	// as a `path`, so the ones already in the history link as well.
	if (capability === 'add_application' && applied) return `/applications/${target.id}`;

	const verb = capability.slice(0, capability.indexOf('_'));
	const resource = capability.slice(capability.indexOf('_') + 1);
	if (resource in PROFILE_RESOURCES) {
		const name = resource as ProfileResourceName;
		const group = movedGroup(capability, change.previous);
		const rowId = group
			? group.rowId
			: verb !== 'reorder' && (verb !== 'add' || applied)
				? target.id
				: null;
		const row =
			rowId === null ? null : await rowPagePath(name, { profileId: actor.profileId }, rowId);
		return row ?? PROFILE_RESOURCES[name].page.path;
	}

	const targeting = targetingFor(capability as Capability);
	if (targeting) {
		return verb === 'add' && applied ? targeting.collection.path : targeting.page(target).path;
	}

	return pageOf(capability)?.path ?? null;
}

/**
 * The one group a reorder moved, where it moved exactly one and recorded it.
 *
 * A reorder's target is the profile and its label the section ("Role project
 * technologies"), because that is how a person's own reorder of the list is
 * logged and the undo matches the two on it. That label does not say whose
 * technologies: a section that sorts within a parent is reordered one parent
 * at a time, and the card named the parent only in small print over the list.
 * So where the request recorded a single group, the card names that group
 * instead, and opens on its page through one of the rows it moved (a child
 * row with no page of its own opens on its parent's; see `rowPagePath`).
 *
 * Null for a reorder of several groups, which the card heads list by list,
 * for one a person made by dragging, which records no names, and for anything
 * that is not a reorder.
 */
function movedGroup(
	capability: string,
	previous: Record<string, unknown>
): { name: string; rowId: number } | null {
	if (!capability.startsWith('reorder_') || !Array.isArray(previous.groups)) return null;
	if (previous.groups.length !== 1) return null;

	const [group] = previous.groups as { name?: unknown; ids?: unknown }[];
	const rowId = Array.isArray(group?.ids) ? Number(group.ids[0]) : NaN;
	if (typeof group?.name !== 'string' || !group.name || !Number.isInteger(rowId)) return null;
	return { name: group.name, rowId };
}

/** What a change's card names as its entry: the target, or the group it reordered. */
function shownTarget<T extends { label: string }>(change: {
	capability: string;
	target: T;
	previous: Record<string, unknown>;
}): T {
	const group = movedGroup(change.capability, change.previous);
	return group ? { ...change.target, label: group.name } : change.target;
}

/**
 * What a change it cannot undo left for the applicant, where the capability has
 * a better answer than naming a page.
 *
 * Asked only of entries with no undo, because that is the branch whose fallback
 * is thin: "change it on your Interview Prep page" describes a stray row well
 * and a version awaiting a verdict badly, and those reach the feed identically.
 * A capability with nothing to add leaves this off and the page name stands.
 *
 * Reads, so it is awaited rather than computed: a note about a past write is
 * usually a claim about what has happened since, and the first version of this
 * could not see that. It told the applicant a version was waiting after they
 * had taken it.
 */
async function noteFor(
	entry: {
		capability: string;
		target: { id: number; label: string };
		fields: Record<string, unknown>;
	},
	actor: CapabilityActor
): Promise<string | null> {
	const def =
		entry.capability in CAPABILITIES ? CAPABILITIES[entry.capability as Capability] : null;
	if (!def?.applicantNote) return null;

	return def.applicantNote(entry.target, pageOf(entry.capability), actor, entry.fields);
}

/**
 * Why a waiting request cannot be applied, as a sentence for its card.
 *
 * The refusal's own words, which are also what a press of Apply would have
 * answered with. Some end without a full stop, because the surface they were
 * first written for adds one, so this closes the sentence. Null for a request
 * that stands, and for one that is only stale: the card names the fields that
 * moved instead.
 */
function refusalFor(refusal: { error: string; moved: string[] } | null): string | null {
	if (!refusal || refusal.moved.length > 0) return null;
	const text = refusal.error.trim();
	return /[.!?]$/.test(text) ? text : `${text}.`;
}

export const load: PageServerLoad = async ({ parent, locals, depends }) => {
	// Reloaded by the page when the live poll says the feed moved: an agent
	// filed a request, or another tab decided one.
	depends('app:ai-changes');
	const { selectedProfile } = await parent();
	if (!selectedProfile) redirect(302, '/home');

	// The same actor the form actions build, because a note reads rows and every
	// read below it is scoped to a profile. Taken from the session rather than
	// assumed, so the staff flag is theirs and not a constant nobody chose.
	const user = locals.user as { is_staff?: boolean; is_admin?: boolean } | undefined;
	const actor: CapabilityActor = {
		profileId: selectedProfile.id,
		isStaff: !!user?.is_staff || !!user?.is_admin
	};

	const [entries, pending] = await Promise.all([
		readEditLog(selectedProfile.id),
		readRequests(selectedProfile.id, ['pending'])
	]);

	// An entry's blocker arrives as an id, and an id is not what the page shows.
	// Resolved here against the same window it was computed over, so the card can
	// say which change to undo first in the words that change is titled with.
	const titles = new Map(entries.map((entry) => [entry.id, entry.title]));

	// Which of these the applicant approved, by the number they approved it
	// under. One query for the window, because the alternative is a lookup per
	// row for a fact most rows do not have.
	const fromRequests = await requestIdsByEdit(
		selectedProfile.id,
		entries.map((entry) => entry.id)
	);

	// Each note reads the row it is about, so they go together rather than one
	// after another. Only the verbs that declare one cost anything: the rest
	// resolve to null without a query, which on a feed that is mostly profile
	// edits is nearly all of them.
	const notes = new Map(
		await Promise.all(
			entries.map(
				async (entry) => [entry.id, entry.revertible ? null : await noteFor(entry, actor)] as const
			)
		)
	);

	// Together as well, and for a similar reason: a role project's page is
	// under its role, which only the project's row knows. A section with no
	// row pages resolves without a query (see `rowPagePath`).
	//
	// Where each request stands is asked here too, before anyone presses Apply:
	// one that approval would refuse (its text changed since, its row is gone,
	// the entry it adds is already there) gets a card that says why, because a
	// button that can only fail is worse than saying so.
	const [requestLinks, entryLinks, standing, drafts] = await Promise.all([
		Promise.all(pending.map((request) => linkFor({ ...request, applied: false }, actor))),
		Promise.all(entries.map((entry) => linkFor({ ...entry, applied: true }, actor))),
		Promise.all(pending.map((request) => requestStanding(request, actor))),
		readReplaced(
			selectedProfile.id,
			pending.map((request) => request.id)
		)
	]);

	return {
		// Everything an agent asked for and nobody has answered. First on the page
		// because it is the only part of this feed with anything outstanding — the
		// rest is history, and history can wait.
		pending: pending.map((request, i) => ({
			id: request.id,
			title: request.title,
			target: shownTarget(request),
			link: requestLinks[i],
			createdAt: request.createdAt,
			// The agent's own account of why. Rendered as text and never as markup:
			// it was authored outside this application, by a model that may have been
			// reading a document a stranger wrote.
			rationale: request.rationale,
			// From the fields as they would be written now, so an entry filed under
			// a parent that has been renamed since reads under its present name.
			changes: describeProposalChanges(request.capability, standing[i].fields, request.previous),
			whereInstead: pageFor(request.capability),
			// What approving does, where the change above does not say it.
			approval: CAPABILITIES[request.capability]?.approvalNote?.(request.previous) ?? null,
			// A delete is approved in two steps, the second saying it cannot be undone
			// and what goes with the entry. `approveRequest` refuses one without it.
			deletes: CAPABILITIES[request.capability]?.irreversible
				? { with: deletedWithChange(request.previous)[0]?.from ?? null }
				: null,
			// The drafts this one replaced, when the app revised its request. Their
			// ids are anchors on this card, so a link to a draft lands here.
			replaces: drafts.get(request.id) ?? [],
			// What changed under it since it was asked for, by label. Non-empty means
			// approving it would overwrite that change, so the card offers Discard only.
			staleFields: (standing[i].refusal?.moved ?? []).map((key) => labelFor(key)),
			// Any other reason approving it would be refused, in the refusal's own
			// words. The card offers Discard only for these too. Null beside
			// `staleFields`, which has a sentence of its own on the card.
			refusal: refusalFor(standing[i].refusal)
		})),
		entries: entries.map((entry, i) => ({
			id: entry.id,
			title: entry.title,
			source: entry.source,
			direct: entry.direct,
			target: shownTarget(entry),
			createdAt: entry.createdAt,
			revertedAt: entry.revertedAt,
			revertible: entry.revertible,
			// What the applicant has to undo before this one, named rather than
			// numbered. See the ordering note in edit-log.ts for why undoing out of
			// order lands on a value nobody chose.
			blockedBy:
				entry.supersededBy === null ? null : (titles.get(entry.supersededBy) ?? 'a later change'),
			whereInstead: entry.revertible ? null : pageFor(entry.capability),
			// Preferred over `whereInstead` where there is one: a capability that
			// knows what it left behind says it better than a page name can.
			applicantNote: notes.get(entry.id) ?? null,
			// What came of a change that did several things, some of which can fail.
			// Not beside a note, which has said it already.
			report: notes.get(entry.id) ? null : (entry.target.report ?? null),
			link: entryLinks[i],
			// The request this was approved as, where it was one. Null for a change
			// that applied on its own, which is most of them.
			fromRequest: fromRequests.get(entry.id) ?? null,
			// Rendered server-side through the same describer the proposal card
			// uses where the change was one, and through its own where it was a
			// deletion or a reorder. `previous` is the before-image the write
			// recorded, which is what makes an applied change reviewable at all.
			changes: describeLoggedChange(entry)
		}))
	};
};

/**
 * Whoever is signed in, and which profile they have selected.
 *
 * A form action gets no `parent()`, so the profile comes from the cookie the
 * same way every other action in this section resolves it. Shared by all three
 * actions because the alternative is three copies of an authorization check.
 */
async function actorFor(
	cookies: Parameters<Actions[string]>[0]['cookies'],
	locals: App.Locals
): Promise<{ profileId: number; isStaff: boolean } | { error: string; status: number }> {
	const user = locals.user as { id: string; is_staff?: boolean; is_admin?: boolean } | undefined;
	if (!user) return { error: 'Not signed in.', status: 401 };

	const profileId = await getSelectedProfileId(cookies, user.id);
	if (!profileId) return { error: 'No profile selected.', status: 400 };

	return { profileId, isStaff: !!user.is_staff || !!user.is_admin };
}

function idFrom(form: FormData): number | null {
	const id = Number(form.get('id'));
	return Number.isInteger(id) && id > 0 ? id : null;
}

export const actions: Actions = {
	revert: async ({ request, cookies, locals }) => {
		const actor = await actorFor(cookies, locals);
		if ('error' in actor) return fail(actor.status, { error: actor.error });

		const id = idFrom(await request.formData());
		if (id === null) return fail(400, { error: 'Invalid change.' });

		const outcome = await revertEdit(id, actor);
		if (!outcome.ok) {
			return fail(outcome.reason === 'not_found' ? 404 : 409, { error: outcome.error });
		}
		return { reverted: id };
	},

	/**
	 * Do what an agent asked for.
	 *
	 * This is the one place a Tier 2 change becomes a write, and it is reached
	 * through a signed-in session on this application's own origin — never
	 * through the MCP server, which has no tool that approves and must not grow
	 * one. That separation is the whole reason the tier exists: it is what
	 * survives an agent that has been talked into something by text it read.
	 */
	approve: async ({ request, cookies, locals }) => {
		const actor = await actorFor(cookies, locals);
		if ('error' in actor) return fail(actor.status, { error: actor.error });

		const form = await request.formData();
		const id = idFrom(form);
		if (id === null) return fail(400, { error: 'Invalid request.' });

		// Sent only by the confirmation a delete asks for; see `approveRequest`.
		const outcome = await approveRequest(id, actor, {
			confirmedDelete: form.get('confirm') === 'delete'
		});
		if (!outcome.ok) {
			return fail(outcome.reason === 'already_decided' ? 409 : 400, { error: outcome.error });
		}
		return { approved: id };
	},

	reject: async ({ request, cookies, locals }) => {
		const actor = await actorFor(cookies, locals);
		if ('error' in actor) return fail(actor.status, { error: actor.error });

		const id = idFrom(await request.formData());
		if (id === null) return fail(400, { error: 'Invalid request.' });

		const outcome = await rejectRequest(id, actor);
		if (!outcome.ok) return fail(409, { error: outcome.error });
		return { rejected: id };
	}
};
