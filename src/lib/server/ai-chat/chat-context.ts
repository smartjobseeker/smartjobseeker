/**
 * What the personal assistant knows about the page the user is on.
 *
 * The chat used to receive a `chatContext` blob that each page hand-curated into
 * `$page.data` and the client posted back: only three pages ever implemented it,
 * it was capped at 6k of JSON, it could only contain what the page had already
 * loaded, and nothing about it was trustworthy (the client could post anything).
 *
 * Now the client sends only *where the user is* — the SvelteKit route id and its
 * params — and this module resolves that to a context request the provider
 * assembles server-side, authorizing the entity against the caller's profile on
 * the way. Adding a page to the assistant's awareness is one row in ROUTE_SCOPES
 * rather than a bespoke load-function block.
 */

import { db } from '#lib/server/db/index.ts';
import { and, eq } from 'drizzle-orm';
import { applications, jobs } from '#lib/server/db/schema.ts';
import type { ContextEntity, GenerationContextOption, RelevanceQuery } from './generation-context';
import type { PageScope } from './page-scope';
import { type OpenText, resolveOpenText, UNSTARTED_TEXT } from './open-text';
import {
	CAPABILITY_PROMPT_BUDGET_CHARS,
	type Capability,
	fitMatchedCapabilities,
	type LiveCapability,
	renderCapabilityPrompt,
	resolveCapabilities
} from './capabilities';
import { buildCapabilityRecord, type CapabilityRecord } from './capability-record';
import { chatQuery } from './relevance-queries';
import { matchProfileSections } from './profile-matching';
import { readOwnedRow } from '#lib/server/profile/write.ts';
import { profileMaySeeJob } from '#lib/server/jobs/job-access.ts';
import { PROFILE_RESOURCE_NAMES, type ProfileResourceName } from '#lib/server/profile/resources.ts';
import {
	type RouteScope,
	sectionCapabilities,
	scopeForRoute,
	ALWAYS,
	EVERY_PAGE_CAPABILITIES
} from './chat-context/scopes';
import { tieredCapabilities, namedChildrenFirst } from './chat-context/child-sections';

export { type RouteScope, normalizeRouteId, scopeForRoute } from './chat-context/scopes';
export {
	tieredCapabilities,
	namedChildrenFirst,
	droppedChildrenNote
} from './chat-context/child-sections';

/**
 * Char budget for the chat's evidence blocks (the profile blob is exempt — see
 * ContextRequest.budgetChars). Still below a generator's default: a chat also
 * replays up to MAX_CONTEXT_MESSAGES turns of conversation into the same
 * window, and on an application page it requests more sources at once than any
 * single generator does.
 *
 * Raised from 20000, which was under what one application actually needs. On a
 * real application with eleven attached emails, the sources measured (under the
 * pre-Activity split, when records and documents were two sources):
 *
 *   jobDetails 5258 · applicationDocuments 15738 · stories 1983 · texts 3362
 *
 * — 26.3k in total, so at 20k the documents lost the budget race to the job
 * description and the assistant reported it could not see them at all. 32k
 * clears that case with room to spare, and the totals plateau there: raising it
 * further bought nothing on the same application. For scale, the profile blob
 * alongside it is 56k and is not charged against this at all, so the extra 12k
 * is a fraction of what every turn already sends.
 *
 * The merge into `application_activity` lowered the ceiling rather than raised
 * it: the two sources had independent totals (40k each in full mode) that could
 * both arrive, where one stream is capped once. Re-measure before tightening.
 *
 * Raised again to 250000 when the application scope moved to `full` activity
 * detail. This is NOT a bigger appetite for the same blocks — it is the size
 * one application actually is. Measured on a real profile's two busiest
 * applications, the rendered blocks came to 137043 and 142031 respectively
 * (activity 129303 / 136556, job 3923 / 1658, pipeline 3817 each). The activity
 * cap above it is 200000, so the ceiling that binds first is that one and not
 * this one — which is the right way round, because it degrades with a note
 * where this one drops the block whole and silently.
 *
 * It used to have to move WITH the activity ceilings: `fitToBudget` keeps or
 * drops a block whole, and activity (40) packs after job (50), so a 150k block
 * against a 32k budget was not a truncated history but no history at all. The
 * interview cheat sheet never got the same raise and lost its whole history to
 * the 24000 default (one application, 2026-10-08). Full-detail activity is now
 * outside the budget for every caller (`unbudgeted` in generation-context.ts),
 * so what this number rations is the job, the pipeline and retrieval, far less
 * than 250000. Re-measure before tightening it.
 *
 * For scale, a worst-case turn is now ~250k of blocks plus the 56k exempt
 * profile blob: ~77k tokens, against a 1M-token writing model and a 131k-token
 * fallback. Room, but no longer negligible — see TOTALS in
 * application-activity.ts on what that costs per turn.
 */
export const CHAT_BUDGET_CHARS = 250000;

/**
 * Resolve the entity the route points at, rejecting anything the caller's
 * profile doesn't own. Returns null when there is no entity, the id is
 * unusable, or access is denied — the chat then degrades to profile-only
 * context rather than failing the message.
 *
 * A job resolves when the profile may see it, which is when it holds the
 * job (jobs/job-access.ts). The route and its
 * id arrive in the request body, so without this the assistant would read any
 * posting's text into its prompt for whoever named its number, which is the
 * one thing the job page refuses.
 */
async function resolveEntity(
	scope: RouteScope,
	params: Record<string, string>,
	profileId: number
): Promise<ContextEntity | null> {
	if (!scope.entity || !scope.param) return null;

	const id = Number(params[scope.param]);
	if (!Number.isInteger(id) || id <= 0) return null;

	if (scope.entity === 'application') {
		const owned = await db.query.applications.findFirst({
			where: and(eq(applications.id, id), eq(applications.profile_id, profileId)),
			columns: { id: true }
		});
		return owned ? { type: 'application', id } : null;
	}

	// Profile sections ARE profile-scoped, unlike jobs: a row that isn't this
	// profile's does not resolve, so a capability never sees it and no source
	// renders it.
	if (scope.entity !== 'job') {
		const row = await readOwnedRow(scope.entity, { profileId }, id);
		return row ? { type: 'profile_section', resource: scope.entity, id } : null;
	}

	return (await profileMaySeeJob(id, profileId)) ? { type: 'job', id } : null;
}

/** The text the page is an editor for, when it is this profile's and on this page's application. */
async function openTextOn(
	scope: RouteScope,
	params: Record<string, string>,
	entity: ContextEntity | null,
	actor: { profileId: number; isStaff: boolean }
): Promise<OpenText | null> {
	if (!scope.text) return null;
	const id = Number(params[scope.text.param]);
	if (!Number.isInteger(id) || id <= 0) return null;
	const applicationId = entity?.type === 'application' ? entity.id : null;
	return resolveOpenText(scope.text.kind, id, applicationId, actor);
}

/**
 * Whether they have already applied to the job they are looking at, said out
 * loud on the job's own page.
 *
 * The route's hint used to assert they had not, because when /jobs/[id] was
 * given a scope that was the case it was written for. It is a constant, and the
 * fact is not: a job with an application against it renders exactly the same
 * page, and the prompt then carried "a job posting they have not applied to
 * yet" beside a pipeline row and a manifest entry for that very application.
 * Cheap to resolve — one indexed lookup on a scope that already read the job —
 * and the answer is useful in both directions, since "no application yet" is
 * what makes "should I apply?" a live question.
 *
 * Deliberately says where the history is rather than pulling it in. The job
 * page is about the posting; the application's own page is where its records
 * live, and naming it is the honest answer to a question this page cannot
 * reach.
 */
async function jobApplicationNote(
	hint: PageScope | undefined,
	entity: ContextEntity | null,
	profileId: number
): Promise<PageScope | undefined> {
	if (!hint || entity?.type !== 'job') return hint;

	const existing = await db.query.applications.findFirst({
		where: and(eq(applications.profile_id, profileId), eq(applications.job_id, entity.id)),
		columns: { id: true }
	});

	return {
		...hint,
		note: existing
			? `They have already applied to this one — it is application ${existing.id}, ` +
				'listed below with the rest of their pipeline. What has happened on it is ' +
				"recorded on that application's own page, not here, so send them there for " +
				'anything they ask about its history.'
			: 'They have not applied to this one yet: there is no application behind it and ' +
				'nothing has been recorded against it.'
	};
}

/**
 * The job behind the entity, as extra ranking signal. The user's message alone
 * is a thin query ("what do you think?"), so the role title and its required
 * skills are folded in — otherwise retrieval on an application page ranks
 * against a pronoun.
 */
async function entityQueryJob(
	entity: ContextEntity | null
): Promise<{ title: string | null; skills_required: unknown } | null> {
	if (!entity) return null;

	const columns = { title: true, skills_required: true } as const;
	const job =
		entity.type === 'job'
			? await db.query.jobs.findFirst({ where: eq(jobs.id, entity.id), columns })
			: (
					await db.query.applications.findFirst({
						where: eq(applications.id, entity.id),
						columns: { id: true },
						with: { job: { columns } }
					})
				)?.job;

	return job ?? null;
}

/**
 * How far back the section matcher may look for a section the conversation is
 * about. Four user turns: long enough to survive an exchange of clarifications
 * about one section, short enough that a section mentioned at the start of a
 * long conversation stops being offered once the subject has moved on.
 */
const MATCH_WINDOW_MESSAGES = 4;

/**
 * The sections the page itself grants, so the matcher does not find them again.
 * Resolving one twice would put two copies of its contract in the prompt.
 */
function grantedSections(scope: RouteScope): ProfileResourceName[] {
	return PROFILE_RESOURCE_NAMES.filter((resource) =>
		(scope.capabilities ?? []).some((capability) => capability.endsWith(`_${resource}`))
	);
}

/**
 * The optional groups, in the order the budget admits them: every section's own
 * verbs first, children before matched ones, and each section's `show_*` after
 * all of them, in groups of its own.
 *
 * Show is the one verb split off its section. A section's verbs are otherwise
 * one offer (see `fitMatchedCapabilities`), but show lists a SECOND set of rows,
 * the hidden ones, where edit and hide share one list, so it can cost a full
 * list on its own. Kept inside the group, it made a matched skills section
 * 2,351 characters too big to sit beside an application page with 25 hidden
 * skills to list, and the whole section would have dropped out of the turn —
 * edit, add and hide lost for the sake of the rarest of the four. Last, it
 * takes only room nothing else wanted. Where it is the page's own subject it is
 * never split off: a hidden role's page offers to show that role, whatever else
 * the turn holds.
 */
export function admissionOrder(
	children: LiveCapability[][],
	matched: LiveCapability[][]
): LiveCapability[][] {
	const isShow = (live: LiveCapability) => live.capability.startsWith('show_');
	const main = (groups: LiveCapability[][]) =>
		groups.map((group) => group.filter((live) => !isShow(live))).filter((g) => g.length > 0);
	const shows = (groups: LiveCapability[][]) =>
		groups.flatMap((group) => group.filter(isShow).map((live) => [live]));

	return [...main(children), ...main(matched), ...shows(children), ...shows(matched)];
}

/**
 * Sections the message named but the page does not offer, resolved the same way
 * the page's own are — `resolveCapabilities` against an entity, so a matched row
 * behaves exactly like a row reached by URL and gets its current values.
 *
 * Returned as one group per section rather than one flat list, because the
 * budget admits a section whole or not at all.
 */
async function matchedCapabilities(
	scope: RouteScope,
	messages: string[],
	actor: { profileId: number; isStaff: boolean }
): Promise<LiveCapability[][]> {
	const recent = messages.slice(-MATCH_WINDOW_MESSAGES);
	const matches = await matchProfileSections({
		messages: recent,
		profileId: actor.profileId,
		exclude: grantedSections(scope)
	});

	return Promise.all(
		matches.map(({ resource, row }) =>
			resolveCapabilities(
				sectionCapabilities(resource),
				row ? { type: 'profile_section', resource, id: row.id } : null,
				actor,
				{ message: recent.join('\n') }
			)
		)
	);
}

/**
 * Build the context request for a chat turn, plus the edits the assistant may
 * propose on it. `message` is the user's newest message — it is the primary
 * ranking signal, since what they just asked is what they want evidence about.
 *
 * `history` is the user's earlier turns, oldest first, and is used only by the
 * section matcher: a follow-up ("actually, make it conversational") names
 * nothing, and would otherwise lose the capability the turn before it earned.
 * It does not widen what may be proposed — every match is re-resolved and
 * re-authorized here, and again at apply time.
 *
 * `isStaff` is read from the session by the caller, never from the request
 * body: the route and its params are client-supplied, and once they gate a
 * capability rather than only scoping reads, everything they touch has to be
 * re-derived server-side. That is why capabilities are resolved here, against
 * the entity this function authorized, and not trusted from the payload.
 */
/**
 * How a turn's candidates are sized for admission, and against what.
 *
 * The JSON chat is sent the prose block, and without one of these admission
 * measures that against CAPABILITY_PROMPT_BUDGET_CHARS. The agent is sent
 * tool definitions instead (agent/tools.ts agentAdmission). `sizer` is given
 * every candidate once, so the slow part of sizing (a tool reads its parents
 * from the database) happens once per turn rather than once per group tried.
 */
export interface AdmissionMeasure {
	budgetChars: number;
	sizer: (candidates: Capability[]) => Promise<(live: LiveCapability[]) => number>;
}

export async function resolveChatContext(opts: {
	routeId: string | null | undefined;
	params: Record<string, string>;
	profileId: number;
	isStaff: boolean;
	message: string;
	history?: string[];
	/** Sized as the prose block when absent; see AdmissionMeasure. */
	admission?: AdmissionMeasure;
	/**
	 * Whether the turn can write the text open on the page: only the agent's
	 * can. The JSON chat has no block to say it in and no way to add a version.
	 */
	writesOpenText?: boolean;
}): Promise<{
	context: GenerationContextOption;
	capabilities: LiveCapability[];
	/** The prompt's block about the text open on the page, "" where there is none. */
	openText: string;
	/**
	 * Why those and not others — every tier that was resolved, admitted or
	 * dropped. Staff-only diagnostics; see capability-record.ts.
	 */
	capabilityRecord: CapabilityRecord;
}> {
	const scope = scopeForRoute(opts.routeId);
	const entity = await resolveEntity(scope, opts.params, opts.profileId);

	// An entity that failed to resolve (deleted, not owned, bad id) drops the
	// sources that need one, rather than shipping empty blocks with headings.
	const sources = [
		...(entity
			? scope.sources
			: scope.sources.filter((s) => s !== 'job' && s !== 'application_activity')),
		...ALWAYS
	];

	// A hint claiming "they are on one application's page" while the application
	// block is missing is worse than no hint: it tells the model to read a bare
	// question as being about something it cannot see. An entity that failed to
	// resolve therefore drops the hint rather than keeping half of it.
	const scopeHint =
		entity || scope.entity === null
			? await jobApplicationNote(scope.hint, entity, opts.profileId)
			: undefined;

	// Jobs resolve for any signed-in user by design (see resolveEntity), so the
	// entity resolving says nothing about edit rights. resolveCapabilities asks
	// each capability's own authorize().
	const actor = { profileId: opts.profileId, isStaff: opts.isStaff };

	const text = opts.writesOpenText ? await openTextOn(scope, opts.params, entity, actor) : null;
	// "Write a first draft" ranks nothing by itself: a text with no job behind it
	// brings what it is about.
	const query: RelevanceQuery = chatQuery(
		[opts.message, text?.topic].filter(Boolean).join('\n'),
		await entityQueryJob(entity)
	);

	// The same window the matcher searches, for the same reason: a section whose
	// list is too long to print narrows to the rows the conversation has named,
	// and "make that one expert" names nothing on its own. See TARGET_LIST_CAP.
	const window = [...(opts.history ?? []), opts.message].slice(-MATCH_WINDOW_MESSAGES);
	const recent = window.join('\n');
	const tiers = tieredCapabilities(scope);

	const [pageSubject, always, ...children] = await Promise.all(
		[tiers.subject, EVERY_PAGE_CAPABILITIES, ...namedChildrenFirst(tiers.children, window)].map(
			(group) => resolveCapabilities(group, entity, actor, { message: recent })
		)
	);

	const subject = text ? [text.live, ...pageSubject] : pageSubject;

	// Three tiers, in the order they may be given up. The page's subject never
	// is, and nor is what every page offers. Its child collections come next,
	// because they are on this page too and a role's projects belong to the turn
	// far more than a section the message merely brushed against. The rest of
	// the profile is last, and gives way first — page bias has to survive a
	// message that names three sections. See `admissionOrder` for the one verb
	// that waits behind all of it.
	const matched = await matchedCapabilities(scope, [...(opts.history ?? []), opts.message], actor);
	const candidates = [subject, always, ...children, ...matched].flat();
	const size = opts.admission
		? await opts.admission.sizer(candidates.map((c) => c.capability))
		: (live: LiveCapability[]) => renderCapabilityPrompt(live).length;
	const budgetChars = opts.admission?.budgetChars ?? CAPABILITY_PROMPT_BUDGET_CHARS;
	const capabilities = fitMatchedCapabilities(
		[...subject, ...always],
		admissionOrder(children, matched),
		budgetChars,
		size
	);

	return {
		capabilityRecord: buildCapabilityRecord({
			subject,
			always,
			children,
			matched,
			admitted: capabilities,
			// Sized again rather than threaded back from the caller: the block is
			// at most the budget, the turn it belongs to is an LLM call, and the
			// alternative is the route knowing how the record is assembled.
			chars: capabilities.length > 0 ? size(capabilities) : 0,
			budgetChars
		}),
		context: {
			query,
			entity: entity ?? undefined,
			sources,
			...text?.context,
			sourceOptions: {
				...scope.sourceOptions,
				...text?.context?.sourceOptions,
				directives: { consumer: 'chat' }
			},
			scopeHint,
			budgetChars: CHAT_BUDGET_CHARS,
			// The one caller that replies: a block left out for budget may be named
			// to the user, who can then narrow what they need. See droppedNote.
			output: 'reply'
		},
		capabilities,
		openText:
			text?.prompt ??
			(opts.writesOpenText && entity && scope.text && opts.params[scope.text.param] === 'new'
				? UNSTARTED_TEXT
				: '')
	};
}
