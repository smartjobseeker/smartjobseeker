/**
 * What a capability is, and what one looks like once it is live on a page.
 */
import type { ContextEntity } from '../generation-context';
import type { FieldKind } from '#lib/server/utils/field-kinds.ts';
import type { ProfileCapability } from '../profile-capabilities';
import type { TextCapability } from '../text-version-capabilities';
import type { TextCreateCapability } from '../text-create-capabilities';
import type { MatchConfigCapability } from '../match-config-capability';
import type { BasicInfoCapability } from '../basic-info-capability';
import type { DirectiveCapability } from '../directive-capability';
import type { TextCommitCapability } from '../text-commit-capabilities';
import type { ReorderCapability } from '../reorder-capabilities';
import type { DeleteCapability } from '../delete-capabilities';
import type { TagCapability } from '../tag-capabilities';
import type { VersionCapability } from '../version-capabilities';
import type { ProjectImageCapability } from '../project-image-capabilities';
import type { RelatedLinkCapability } from '../related-link-capabilities';
import type { PeopleCapability } from '../people-capabilities';
import type { ImportTaskCapability } from '../import-task-capabilities';
import type { EditSource } from '../edit-log';
import type { TierDecision } from '#lib/server/mcp/tiers.ts';
import type { ProposedChange } from './prompt';

/**
 * The hand-written capabilities: jobs and applications, whose semantics are
 * bespoke enough that generating them would mean describing the exceptions.
 */
type HandWrittenCapability =
	| 'edit_job_details'
	| 'edit_job_description'
	| 'edit_job_skills'
	| 'edit_application_details'
	| 'update_application_status'
	| 'add_activity_record'
	| 'add_application'
	| 'add_jobs';

/**
 * Everything the assistant may propose. The profile half is generated from
 * `PROFILE_RESOURCES` (see profile-capabilities.ts for why those are not
 * written out here) and the text half from the kinds in
 * `texts/profile-texts.ts`, for the same reason: a version verb per kind, and a
 * create verb for the two kinds an agent may start rather than only append to.
 */
export type Capability =
	| HandWrittenCapability
	| ProfileCapability
	| TextCapability
	| TextCreateCapability
	| TextCommitCapability
	| MatchConfigCapability
	| BasicInfoCapability
	| DirectiveCapability
	| ReorderCapability
	| DeleteCapability
	| TagCapability
	| VersionCapability
	| ProjectImageCapability
	| RelatedLinkCapability
	| PeopleCapability
	| ImportTaskCapability;

/** The concrete row a capability acts on, once resolved from the page entity. */
export interface CapabilityTarget {
	id: number;
	/** Names the thing in the proposal card and in the prompt. */
	label: string;
	/**
	 * The row's own name, when its label carries context as well.
	 *
	 * Only used to decide whether a message named this row (see `fitTargets`),
	 * and only a skill has one: its label is "Python — Backend (Python /
	 * Django)", where everything after the dash belongs to the group. Matching on
	 * the whole of that makes every skill in the group answer to the words in its
	 * group's note — measured, once the note went into the label: asking about
	 * Python matched all 33 rows of Backend, which is not narrowing at all.
	 */
	match?: string;
	/**
	 * Where a person opens this row, for the rows whose id does not say.
	 *
	 * A job is at /jobs/{id} and an application at /applications/{id}, so both
	 * are a template away from the id and neither sets this. A cover letter is at
	 * /applications/{application}/texts/{id}, and the application half is only
	 * known to whoever read the row — which is the resolver, long before anything
	 * needs the URL. So it travels on the target rather than being looked up
	 * again by a caller that has already paid for the read.
	 */
	path?: string;
	/**
	 * On a stored request whose fields name a parent row: the id of the row the
	 * name meant when the request was made.
	 *
	 * Only a request carries it, and only for a capability that declares
	 * `CapabilityDef.parent`. It is read back when the request is approved, so
	 * the entry lands under that row whatever the row is called by then. See
	 * `mcp/requests.ts`.
	 */
	parentId?: number;
	/**
	 * What an add made, in words, where one call makes more than a label can
	 * name.
	 *
	 * Only `add_jobs` sets it: one upload can add forty jobs and skip three the
	 * profile already held, and both the agent (`appliedNote`) and the changes
	 * feed (`applicantNote`) have to be able to say which.
	 */
	report?: string;
	/** For a text: whether its versions are marked final and sent. Not a letter's cheat sheet. */
	marks?: boolean;
	/** For a version just added to one: whether it waits for the applicant to use it. */
	waiting?: boolean;
	/** The version an add made, for the undo of one that became the text. */
	version?: number;
}

/** Who is asking. Passed to authorize; never taken from the client. */
export interface CapabilityActor {
	profileId: number;
	isStaff: boolean;
}

/** The chat turn a write was made in. */
export interface WriteTurn {
	/** What the user typed, or null when a button on the page asked. */
	request: string | null;
	/** The turn's first `ai_chats` row. */
	aiChatId: number;
}

/** How a write came about, for a capability whose write depends on it. */
export interface WriteContext {
	/** Which surface it came from. */
	source: EditSource;
	/** The chat turn it was made in; see chat-text-versions.ts. */
	turn?: WriteTurn;
	/**
	 * Set for a request a person decides, absent for a write nobody was asked about.
	 * `stored` is the before-image the request was recorded with, once there is one:
	 * absent while it is being filed, given when it is approved.
	 */
	approval?: { stored?: Record<string, unknown> };
}

export interface CapabilityDef {
	/** Shown in the prompt's capability list and on the proposal card. */
	title: string;
	/**
	 * The row this capability acts on for the given page entity, or null when the
	 * page has nothing for it to act on (an application with no job attached, a
	 * profile-only page).
	 */
	resolve(entity: ContextEntity | null, actor: CapabilityActor): Promise<CapabilityTarget | null>;
	/**
	 * The rows this capability may act on when the page is about a *list* rather
	 * than one row — the languages page, not one language.
	 *
	 * Optional, and tried only when `resolve` came back empty, which is what
	 * gives the page its bias: a page that names its row keeps that row, and
	 * only a page that names none offers a choice. A capability without this is
	 * simply never live on a list.
	 *
	 * Every row it returns must already be authorized. The model picks from this
	 * list by id and cannot name anything outside it — it may name a row, never
	 * reach one.
	 */
	resolveMany?(entity: ContextEntity | null, actor: CapabilityActor): Promise<CapabilityTarget[]>;
	/** Re-asked at apply time. Returning false drops the capability silently. */
	authorize(target: CapabilityTarget, actor: CapabilityActor): Promise<boolean>;
	/**
	 * Current values, so the model proposes a diff and the card can show one.
	 *
	 * Takes the actor because not every row is readable by whoever asked. A job
	 * is — /jobs/[id] renders any job to any signed-in user — but a profile row
	 * read by id alone would put another applicant's history into this one's
	 * prompt. The capabilities that don't need it ignore it.
	 */
	current(
		target: CapabilityTarget,
		actor: CapabilityActor,
		/**
		 * The row the page is about, where there is one and the caller knows it.
		 *
		 * Only `resolveCapabilities` passes it, and only a child collection reads
		 * it: what a role's page has to say about its projects is *its* projects,
		 * not every project on the profile. The apply paths deliberately do not
		 * pass it — a proposal is applied from a card, long after any page, and
		 * the wider list is both the honest answer there and the permissive one.
		 */
		entity?: ContextEntity | null
	): Promise<Record<string, unknown>>;
	/**
	 * The fields this capability can change, by kind. One declaration drives
	 * both the wire schema (buildProposalSchema) and the coercion applied to
	 * what comes back (pickCapabilityFields), so the two cannot drift.
	 *
	 * Field names must not collide across capabilities: buildProposalSchema
	 * merges the live ones into a single object for the provider, and a
	 * collision would let one capability's value land in another's payload.
	 */
	fields: Record<string, FieldKind>;
	/**
	 * The prose contract for this capability — what its fields mean and what a
	 * valid value looks like.
	 *
	 * Prose, not just a schema: passing a schema is not enough with either
	 * provider here — gpt-oss returns bare arrays and lists where strings belong,
	 * and Gemini has silently dropped `.transform()`ed fields. Spelling out the
	 * JSON contract in words is what makes structured output hold.
	 *
	 * A plain string, and deliberately so: it holds nothing about the row being
	 * edited, so it can be rendered before a target exists. That is what an MCP
	 * server needs — `list_tools` answers with descriptions long before anyone
	 * has said which job they mean — and it is why this was split out of the
	 * function that used to render the whole block. Rules that hold for *every*
	 * capability don't belong here either; they live once in the preamble of
	 * renderCapabilityPrompt, not n times in the prompt.
	 */
	contract: string;
	/**
	 * The fields a call is worthless without, for the tool schema to say so.
	 *
	 * Absent for every capability that patches columns, and correctly: an edit is
	 * a partial patch, so any subset of its fields is a valid call and a schema
	 * claiming otherwise would refuse the ordinary case. It is set where the
	 * capability's whole content is ONE value — a version of a text is the text —
	 * and a call without it is not a smaller change but no change at all.
	 *
	 * The schema is the only place this can be said in time. `validate` refuses
	 * the same call, but a refusal arrives after the model has already committed
	 * to it; a required field is read while it is still deciding what to send.
	 */
	requiredFields?: string[];
	/**
	 * Whether this capability's target is the profile's own single row, rather
	 * than one named by id or one it is about to create.
	 *
	 * `resolve` answers from the actor alone for these, so there is nothing for a
	 * caller to name. The chat never needed to know — it resolves from a route
	 * either way — but MCP has no page, and `resolveTarget` had exactly two
	 * shapes: an id argument, or an `add_` that makes a row. A settings row is
	 * neither, and without this it would ship a tool demanding an `entry_id` for
	 * a section that has no entries.
	 */
	singleton?: boolean;
	/**
	 * Sending no fields is a whole request: the verb's own act needs nothing
	 * more, and every field it has is optional (a delete with nowhere named to
	 * move what depends on it). Without this, a call that sends none is refused
	 * as one whose field names were all misspelled.
	 */
	noFieldsNeeded?: boolean;
	/**
	 * This capability's current state, for the model to propose against.
	 *
	 * Defaults to `renderCurrent` — a list of the fields and their values, which
	 * is what a diff needs. Capabilities override it when what the model needs to
	 * see isn't that: the long texts show their lengths because the texts
	 * themselves arrive through a context source, and an entry log shows the
	 * chronology it is about to add to because there is no row to diff yet.
	 */
	renderState?(current: Record<string, unknown>): string;
	/**
	 * The languages besides English this capability writes for this actor, and
	 * what each listed row already has in them.
	 *
	 * Only a profile section whose text also prints in another language has
	 * this, and it answers with no languages on a profile that has never
	 * translated anything — which is most of them, and which then costs nothing on
	 * any surface. The fields themselves are in `fields` either way, a twin per
	 * column per language (`reference.text.nl`), because that map is the
	 * coercion's allow-list and cannot wait for a profile. What this decides is
	 * which of them a model is shown. See `section-translations.ts`.
	 *
	 * The notes are for a LIST, keyed by row id: "Dutch: text". A page about one
	 * row shows its translations among its current values, but a list shows only
	 * labels, and without the note a model changing a listed row's English cannot
	 * know it has a Dutch version to keep in step.
	 */
	translations?(
		targets: CapabilityTarget[],
		actor: CapabilityActor
	): Promise<{ languages: string[]; notes: Record<number, string> }>;
	/**
	 * Whether a field may be dropped on its way to `apply` because its value
	 * already matches the row.
	 *
	 * Absent for everything that patches columns independently, which is the
	 * common case and the reason MCP narrows a call to what it actually changes:
	 * re-stating a value writes nothing, and an approval card that says nothing
	 * is worse than no card.
	 *
	 * Set where the fields are ONE state rather than a patch, so that dropping
	 * one changes the meaning of the others. `update_application_status` clears
	 * the stage when the status moves and no stage was sent, so a stage that was
	 * sent and happened to equal the current one, narrowed away as "unchanged",
	 * came out the far end as a clear the agent never asked for and the card
	 * never showed. The next actions that once made that reachable ("Awaiting
	 * response" was one in two phases) are gone, and the flag stays, because a
	 * round field still means nothing apart from the status it is sent with.
	 *
	 * Only the MCP path narrows. A chat proposal already stores every field it
	 * was given, and drops the unchanged ones from the CARD rather than from the
	 * write.
	 */
	writesOneState?: boolean;
	/**
	 * What a new request does with one that waits for the same verb on the same
	 * row, where that cannot be told from the rest of this definition
	 * (`createRequest`).
	 *
	 * `merge`: the fields are a patch, although there is a `beforeImage`. It must
	 * hold each field's old value under the field's own name.
	 * `replace`: the new one is the whole of it, and an `add_*` that names a row
	 * rather than the list it adds to.
	 */
	waitingRequests?: 'merge' | 'replace';
	/**
	 * For an `add_*`: whether a new request asks for the same new entry as one
	 * already waiting, given the fields of both. The new one then takes its place
	 * and keeps the fields it was not sent, as an edit does.
	 *
	 * Absent, every add is an entry of its own: two of them on one profile are two
	 * new rows. Set where the second could never be applied after the first, so a
	 * second card is a revision and not a second row.
	 */
	revisesWaiting?(fields: Record<string, unknown>, waiting: Record<string, unknown>): boolean;
	/**
	 * How much friction one write of this capability earns, where the generic
	 * grading gets it wrong. Return null to fall through to it.
	 *
	 * `tierForWrite` grades a call by what it replaces: filling a blank is
	 * additive, writing over a value someone chose is not. That is the right
	 * question for a column holding prose, and the wrong one for a column holding
	 * a *state*. `applications.status` is notNull with a default, so it is never
	 * blank and every move through the pipeline scored as an overwrite — which
	 * put "they invited me to a second interview" behind the same approval as
	 * rewriting a summary. The generic rule was not wrong about the mechanics; it
	 * had no way to know that one of those is undone with a click and visible the
	 * moment it happens, and the other is not.
	 *
	 * Only MCP asks. The chat proposes everything regardless of what this says.
	 *
	 * The burst ceiling is checked BEFORE this and cannot be overridden — a
	 * capability may say its own write is cheap; it may not say that the
	 * twenty-first one in an hour still is.
	 */
	tierFor?(fields: Record<string, unknown>, current: Record<string, unknown>): TierDecision | null;
	/**
	 * Nothing can put this write back: a delete. Such a change is always a request
	 * (`tiers.ts`, whatever `tierFor` says), and approving it takes a second,
	 * explicit confirmation that says so (`approveRequest`), because a request
	 * card is otherwise accepted in one click.
	 */
	irreversible?: boolean;
	/** Checks the schema can't express. Runs before apply, and before storing a proposal. */
	validate(
		fields: Record<string, unknown>,
		current: Record<string, unknown>
	): { ok: true } | { ok: false; error: string };
	/**
	 * Commit. Called only after authorize and validate have passed again.
	 *
	 * The actor is here for the same reason it is on `current`: a write through
	 * the profile write layer is authorized against a profile, and a capability
	 * wrapping it has to say whose. Job writes don't need it and don't take it.
	 *
	 * ## An add returns the row it made
	 *
	 * Everything else returns nothing, and the `target` it was called with is
	 * both what it wrote to and what the history names. An `add_*` has no row
	 * when it starts — its target is the profile, or the application the entry
	 * is filed under — so without this the created row has no id anywhere: the
	 * log named "their role projects", and nothing downstream could say which
	 * entry an accepted proposal had produced.
	 *
	 * That is not a cosmetic gap. `write.ts` logs a person's add against the row
	 * it created, so the same action recorded through a proposal and through the
	 * form disagreed about what it had touched — against a module whose premise
	 * is that the two are the same write. And a thread cannot tell the model
	 * "that one exists now, edit it rather than adding it again" without an id
	 * to point at, which is the duplicate this and `checkDuplicate` were added
	 * together to stop.
	 */
	apply(
		target: CapabilityTarget,
		fields: Record<string, unknown>,
		current: Record<string, unknown>,
		actor: CapabilityActor,
		/**
		 * Which surface this write came from, and whether a person approved it.
		 *
		 * Last and optional, so the capabilities it makes no difference to do not
		 * name it. A directive carries its source on the row, where the page that
		 * lists them shows it; a text's version is the chat's or an app's, and
		 * becomes the text on an approval; an application's sent date marks its
		 * texts sent, all of them only when a person said so.
		 */
		context?: WriteContext
	): Promise<CapabilityTarget | void>;
	/**
	 * What an undo of this write would need to know, when that isn't "the old
	 * values of the fields being written".
	 *
	 * `executeCapability` records the fields it is about to overwrite, which is
	 * the right before-image for every capability that patches columns. It is the
	 * wrong one for a write whose content is not a field patch: `hide_*` carries
	 * no fields at all — naming the row is the whole proposal — so the default
	 * narrows to `{}` and there is nothing to put back.
	 *
	 * Declared here rather than special-cased in `executeCapability` because the
	 * question is the capability's own: only it knows what its write disturbed.
	 */
	beforeImage?(
		target: CapabilityTarget,
		current: Record<string, unknown>,
		actor: CapabilityActor,
		/**
		 * The write about to happen, for the before-image that depends on it.
		 *
		 * Last, so the implementations that do not need it do not name it. Only
		 * `use_<kind>_version` reads it: its field is a version id, and both what
		 * that write replaces and what it puts there are rows this has to fetch —
		 * neither is in `current`, which counts the trail rather than reading it.
		 */
		fields: Record<string, unknown>,
		/** As for `apply`. */
		context?: WriteContext
	): Promise<Record<string, unknown>>;
	/**
	 * The keys of this capability's `beforeImage` that hold what its write
	 * REPLACES, which approving a stored request checks have not moved since it
	 * was asked for (see `changedSince`).
	 *
	 * Without a `beforeImage` there is nothing to declare: the default image is
	 * the written fields' old values, and every key of it is checked. With one,
	 * only the keys named here are, because the rest of an image is often not a
	 * before at all — `use_<kind>_version` stores the version's text, which is
	 * the after, and a reorder stores display names that a rename would change
	 * without making the order wrong. A capability with a `beforeImage` and no
	 * list is not checked.
	 */
	guardedKeys?: readonly string[];
	/**
	 * For a capability whose fields name a parent row (the role a project is
	 * filed under, the category a skill is in): how a stored request keeps hold
	 * of that row.
	 *
	 * The fields name it by label, because a label is what a model can be shown
	 * and a wrong label is a refusal that lists the right ones. A label is also
	 * what the applicant edits. A request that waited while its parent was
	 * renamed named something no row answered to any more, so approving it was
	 * refused, and approving the rename first was enough to do that to every
	 * addition waiting under it.
	 *
	 * So a request also records which row the name meant when it was asked for
	 * (`resolve`, kept as `CapabilityTarget.parentId`), and approval names that
	 * row as it is called by then (`follow`). The name still goes through
	 * `validate` and the write layer like any other, which is what keeps the
	 * duplicate check and the ownership check on the parent where they were.
	 */
	parent?: {
		/**
		 * The row the fields' parent name means right now. Null when they name
		 * none, or the name reaches no row or more than one.
		 */
		resolve(fields: Record<string, unknown>, actor: CapabilityActor): Promise<number | null>;
		/**
		 * The fields with their parent named as row `parentId` is called now.
		 * Refused when that row is gone: there is nothing left to file under.
		 */
		follow(
			fields: Record<string, unknown>,
			parentId: number,
			actor: CapabilityActor
		): Promise<{ ok: true; fields: Record<string, unknown> } | { ok: false; error: string }>;
	};
	/**
	 * The before and after this write should be REVIEWED as, where its fields are
	 * not it.
	 *
	 * `describeProposalChanges` pairs each field a call sent with the value the
	 * row held, which is the right review of a column patch and useless for a
	 * write whose field is a *handle*. `use_cheat_sheet_version` sends one
	 * integer, and a card reading "Version id: 2 → 4" asks somebody to approve a
	 * text nobody showed them — on the one surface whose whole purpose is that
	 * they read it first.
	 *
	 * Synchronous, and reads nothing. Both callers are renderers holding a stored
	 * row and no database: the approval card built in `/data/ai-changes` and the
	 * history feed under it. A capability that needs more than its fields carry
	 * puts it in `beforeImage`, which runs once, at the moment the request is
	 * recorded, and reads it back here.
	 */
	describeChanges?(
		fields: Record<string, unknown>,
		previous: Record<string, unknown>
	): ProposedChange[];
	/**
	 * Put back what this capability's write replaced, from the log's before-image.
	 *
	 * Optional, and its absence is a real answer rather than a gap. Undo exists
	 * for writes **nothing else can reverse** — a rewritten summary is gone, and
	 * only the before-image has it.
	 *
	 * An `add_*` reverses differently: there is no before-image to put back, so
	 * the undo is the row's removal. The generated profile adds do this, under
	 * the guards in `profile-capabilities.ts` that keep it to a row the registry
	 * made and nothing has been hung off since — which is not the general delete
	 * the hide-not-delete design refused, and does not give the registry one. An
	 * add that cannot promise that much leaves this off, and the feed says which
	 * page to go to instead.
	 *
	 * Whatever this writes goes through the same ownership check as any other
	 * write — a log row is a record, not a licence.
	 */
	revert?(
		target: CapabilityTarget,
		previous: Record<string, unknown>,
		actor: CapabilityActor
	): Promise<void>;
	/**
	 * Whether the change this before-image was recorded for has an undo. Only for a
	 * verb where some have and some have not: a new version of a text is undone when
	 * it became the text, and when it only joined the timeline there is nothing to
	 * put back. Absent means every change of a verb with a `revert` has one.
	 */
	canRevert?(previous: Record<string, unknown>): boolean;
	/**
	 * What approving this request does, where its diff does not say. On the card and
	 * in the agent's result, so it is worded for either.
	 */
	approvalNote?(previous: Record<string, unknown>): string | null;
	/**
	 * What a direct write left undone, for the agent to pass on. Added to the result
	 * where `appliedNote` takes the place of its closing sentence.
	 */
	leftoverNote?(previous: Record<string, unknown>): string | null;
	/**
	 * What to tell the agent once the write has landed, where the generic answer
	 * would be wrong rather than merely thin.
	 *
	 * MCP's applied-result ends by saying how the applicant takes the change
	 * back: an undo from the feed where there is a `revert`, and otherwise the
	 * page holding the delete button. Both sentences assume the write changed
	 * what somebody reads, and a version written into a text's timeline has not —
	 * the letter still says what it said. An agent that reports that as an
	 * updated letter has told the applicant something false about their own
	 * application, so the capability that knows better says so itself.
	 *
	 * Only MCP asks, the same as `tierFor`: the chat's proposals are applied from
	 * a card the applicant is already looking at.
	 */
	appliedNote?(target: CapabilityTarget, page: { name: string; path: string } | null): string;
	/**
	 * What this write left for the APPLICANT to do, for the changes feed to say
	 * in place of its generic line.
	 *
	 * The sibling of `appliedNote` and not a reuse of it: that one is addressed
	 * to the agent, in the second person, and ends by telling it what to say.
	 * Rendering it to the applicant would hand them instructions written for
	 * somebody else.
	 *
	 * Only consulted for an entry the feed cannot undo, where its fallback is to
	 * name the page and stop. That answer is right for a row they might want to
	 * delete and wrong for a version waiting on their verdict, and the feed
	 * cannot tell those apart — the capability can, so it says.
	 *
	 * Async, and given the actor and the fields the change wrote, because what
	 * is worth saying about a past write usually depends on what has happened
	 * since. A version add is the case: it is waiting until the applicant takes
	 * it, and then it is not. The first version of this was a pure function of
	 * the capability, so it said "waiting" forever — a note that can go stale is
	 * worse than the generic line it replaced, which could only be thin.
	 *
	 * Costs a read per entry that declares one, so it stays on the verbs where
	 * the answer actually changes.
	 */
	applicantNote?(
		target: CapabilityTarget,
		page: { name: string; path: string } | null,
		actor: CapabilityActor,
		fields: Record<string, unknown>
	): Promise<string>;
	/**
	 * Who may undo this, for the verbs whose logged target is not the target the
	 * write was addressed to.
	 *
	 * An `add_*` is addressed to an owner — a profile, an application — and
	 * `executeCapability` then logs the row it made instead, because that is the
	 * thing that appeared. So the undo arrives naming a row, and `authorize`,
	 * which was written to vet an owner, refuses it.
	 *
	 * Split out rather than widened, because for some verbs the target is not
	 * merely a label: `add_letter` passes it to `create.insert` as the owning
	 * application. An `authorize` taught to accept both shapes would also accept
	 * a proposal naming a letter, and file the new one under it.
	 *
	 * Absent means `authorize` answers both, which is right wherever the write
	 * ignores the target and takes its owner from the actor.
	 */
	authorizeRevert?(target: CapabilityTarget, actor: CapabilityActor): Promise<boolean>;
}

/** A capability that resolved and authorized for this turn. */
export interface LiveCapability {
	capability: Capability;
	/**
	 * The rows it may act on, every one already authorized.
	 *
	 * One on a page about a single row, which is the case the page bias exists
	 * to produce. Several on a list page, where the model names which by id.
	 */
	targets: CapabilityTarget[];
	/**
	 * The single target's current values, for the model to propose a diff
	 * against and the card to show one.
	 *
	 * Null when there are several. There is no one row to diff, and printing
	 * every row's values is precisely what the prompt budget cannot hold — the
	 * list shows labels, and the values are re-read for whichever row the model
	 * names.
	 */
	current: Record<string, unknown> | null;
	/**
	 * Rows this capability can reach that are not in `targets`, when the list was
	 * too long to print. Absent for every section that fits, which is all of them
	 * but skills on an ordinary profile.
	 *
	 * Carried rather than left implicit because the block has to SAY so. A
	 * truncated list that reads like the whole list is a model confidently
	 * telling someone they have no such skill.
	 */
	omitted?: number;
	/**
	 * The languages besides English this capability can write here, when there
	 * are any. See `CapabilityDef.translations`.
	 */
	languages?: string[];
	/** What a listed row already has in those languages, by row id: "Dutch: text". */
	notes?: Record<number, string>;
}
