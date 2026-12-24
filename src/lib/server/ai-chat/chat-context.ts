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
import type {
	ContextEntity,
	ContextSource,
	GenerationContextOption,
	RelevanceQuery,
	SourceOptions
} from './generation-context';
import { LIST_PIPELINE_BUDGET_CHARS } from './application-pipeline';
import type { PageScope } from './page-scope';
import { type OpenText, resolveOpenText, UNSTARTED_TEXT } from './open-text';
import type { TextKind } from '#lib/server/texts/profile-texts.ts';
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
import {
	PROFILE_RESOURCE_NAMES,
	PROFILE_RESOURCES,
	type ProfileResourceName
} from '#lib/server/profile/resources.ts';
import { type ProfileCapability, resourceForCapability, verbsFor } from './profile-capabilities';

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

/** Which entity a route is about, and what the assistant should draw on there. */
export interface RouteScope {
	/**
	 * What the page is about. A profile section names which section, because the
	 * seven of them share an id space and the route id is the only thing that
	 * says which table a `[id]` belongs to.
	 */
	entity: 'application' | 'job' | ProfileResourceName | null;
	/** Route param holding the entity id. Ignored when entity is null. */
	param?: string;
	sources: ContextSource[];
	/**
	 * Edits the assistant may propose here — see capabilities.ts. Declaring one
	 * is not granting it: each is re-resolved and re-authorized per turn, and
	 * again at apply time, so listing a capability a user can't exercise just
	 * means they never hear about it.
	 */
	capabilities?: Capability[];
	/**
	 * Per-source tuning for this route. A source's default is sized against the
	 * page it was built for; a route where the same source means something
	 * different (background vs. subject) says so here rather than the source
	 * trying to infer it.
	 */
	sourceOptions?: SourceOptions;
	/**
	 * The text this page is an editor for: which kind, and the param holding its
	 * id. See open-text.ts.
	 */
	text?: { kind: TextKind; param: string };
	/**
	 * What this page is, in prose, for the model. Every route states its own —
	 * including the ones sharing a scope object, because two pages can want the
	 * same evidence and still mean different things by a bare question.
	 */
	hint?: PageScope;
}

/** Profile-only pages: no entity, just the applicant and their material. */
const PROFILE_SCOPE: RouteScope = {
	entity: null,
	sources: ['profile', 'projects', 'stories']
};

/**
 * Every verb a section has, wherever it is reachable. Adding an entry is the
 * same request from a list and from one entry's page ("add another role"), and
 * hiding follows the same targeting as editing — so nothing here grants a
 * subset of what the section supports. Showing is granted the same way and
 * narrows itself: it resolves only rows that are hidden, so on a page with none
 * it is simply not live.
 *
 * What it supports is not uniform: three sections have no `hide` or `show`,
 * because nothing filters them on a document. That is `verbsFor`'s to know, not
 * this table's.
 */
function sectionCapabilities(resource: ProfileResourceName): Capability[] {
	return verbsFor(resource) as Capability[];
}

/**
 * The route a section's rows are edited on.
 *
 * Three cases, and the third is what the child collections needed. A section
 * with a detail page is edited there. A section without one is edited on its
 * list. A section owned by a parent row is edited wherever its PARENT is —
 * because that is what "owned by a parent row" means on a page: a role's
 * projects, achievements and technologies are all on the role's own page, and
 * a project's technologies are on the same page one level further in.
 *
 * Recursive rather than one level, for the one section that is two away.
 * Skills come out unchanged: their category has no detail page, so both land
 * on /profile/skills exactly as before.
 *
 * The alternative was a child declaring the route itself, which would have put
 * `/profile/work-experience/[id]` in five places and made a section's page and
 * its parent's able to disagree.
 */
function editRouteFor(name: ProfileResourceName): string {
	const resource = PROFILE_RESOURCES[name];
	if (resource.owner.via === 'parent') return editRouteFor(resource.owner.parent);
	return resource.detailPath ? `${resource.page.path}/[id]` : resource.page.path;
}

/**
 * Where the assistant may propose a section edit, derived from the declaration
 * rather than listed again here.
 *
 * A section with a detail page gets its row from the URL: the scope names an
 * entity, so `resolve` finds it and the model is never offered a choice it did
 * not need. A section without one gets the capability on its LIST page instead —
 * `resolve` finds nothing, `resolveMany` offers every row, and the model names
 * which.
 *
 * That asymmetry is deliberate rather than incidental. Offering every row costs
 * a line of prompt each, which is nothing for a language and a great deal for a
 * work experience, and the sections with big rows are exactly the ones that have
 * a page of their own to be specific on.
 *
 * Built by page PATH rather than by section, because /profile/skills holds two
 * of them — the skills and the groups they are filed under. Keyed by section it
 * would have been an object literal with a duplicate key, where the second
 * silently wins and half the page's verbs are never offered: the assistant could
 * rename a category and not add a skill, on a page showing both, for no reason
 * a reader of either file could see.
 *
 * Every one keeps PROFILE_SCOPE's sources. The row's own text already arrives in
 * the profile blob, so these pages add a *subject*, not evidence.
 */
const PROFILE_SECTION_SCOPES: Record<string, RouteScope> = (() => {
	const scopes: Record<string, RouteScope> = {};
	const granted: Record<string, Capability[]> = {};

	for (const resource of PROFILE_RESOURCE_NAMES) {
		for (const capability of sectionCapabilities(resource)) {
			(granted[editRouteFor(resource)] ??= []).push(capability);
		}
	}

	for (const resource of PROFILE_RESOURCE_NAMES) {
		const { page, detailPath, label } = PROFILE_RESOURCES[resource];

		// The list page. Present for every section, capabilities or not: it is
		// where the hint lives, and a section reached by URL grants its verbs on
		// the detail route instead.
		scopes[page.path] = {
			...PROFILE_SCOPE,
			...(granted[page.path]?.length ? { capabilities: granted[page.path] } : {}),
			hint: {
				page: `their ${page.name.toLowerCase()}, on their profile`,
				// A list, so a bare question is about the section rather than one
				// row. Where a capability is live here, its block names the rows;
				// this says the page does not.
				subject: null
			}
		};

		if (detailPath) {
			const route = `${page.path}/[id]`;
			scopes[route] = {
				...PROFILE_SCOPE,
				entity: resource,
				param: 'id',
				capabilities: granted[route] ?? [],
				hint: { page: `one ${label}'s own page`, subject: `that ${label}` }
			};
		}
	}

	return scopes;
})();

/**
 * A route's capabilities split into what it must offer and what it can drop.
 *
 * A detail page is *about* one row, and that row's section is the promise the
 * page makes — dropping it would be the failure this whole layer exists to
 * avoid. What hangs off it is a different matter. A role's page also carries its
 * projects, achievements and technologies, and on a busy role those are four
 * more sections' worth of contract on every turn: measured at 30,420 characters
 * against a 22,000 budget for the heaviest role on the dev profile, where the
 * role's own three verbs are 8,572 of it. So they are offered while they fit and
 * given up whole when they do not, exactly as a matched section is.
 *
 * A LIST page has no subject, so nothing here is optional on one: /profile/skills
 * grants skills and their groups, both of which are what that page IS. That is
 * also what keeps this from changing anything that existed before the child
 * collections — every route that had capabilities before has the same ones in
 * `subject` now.
 *
 * Grouped by section rather than by verb, because a section's verbs are one
 * offer: admitting the edit without the add would leave the model able to
 * correct a project and not to add one, for a reason no prompt states.
 */
export function tieredCapabilities(scope: RouteScope): {
	subject: Capability[];
	children: Capability[][];
} {
	const declared = scope.capabilities ?? [];
	if (!scope.entity || scope.entity === 'job' || scope.entity === 'application') {
		return { subject: declared, children: [] };
	}

	const subject: Capability[] = [];
	const bySection = new Map<ProfileResourceName, Capability[]>();

	for (const capability of declared) {
		// Split at the FIRST underscore, not by suffix: `edit_work_experience` and
		// `edit_work_experience_project` are two sections whose names are a prefix
		// of each other, and a suffix test on them answers by declaration order.
		const section = resourceForCapability(capability as ProfileCapability);
		if (!(section in PROFILE_RESOURCES) || section === scope.entity) {
			subject.push(capability);
			continue;
		}
		bySection.set(section, [...(bySection.get(section) ?? []), capability]);
	}

	// Declaration order, which is where the ordering decision lives: it is what
	// decides which children survive a budget that cannot hold them all, and
	// PROFILE_RESOURCES lists them most useful first for that reason. The
	// conversation can overrule it; see `namedChildrenFirst`.
	return {
		subject,
		children: PROFILE_RESOURCE_NAMES.flatMap((name) => {
			const group = bySection.get(name);
			return group ? [group] : [];
		})
	};
}

/**
 * What a child collection is called on its parent's page: the last word of its
 * label, so "achievement" for a role's achievements and "technology" for a
 * role's technologies.
 *
 * Not the section matcher's terms. Those are built to tell sections apart
 * across the whole profile, so they insist on "role achievement", and nobody on
 * a role's page says that: they say "the achievements" or "this bullet". On the
 * page the parent is already given, and the bare noun is enough. Two children
 * that end in the same word ("technology", for a role's and for its projects')
 * are both named by it, which is the right answer to a message that does not
 * say which.
 */
function childNouns(resource: ProfileResourceName): string[] {
	const noun = PROFILE_RESOURCES[resource].label.trim().split(/\s+/).at(-1)?.toLowerCase() ?? '';
	if (!noun) return [];
	// The plurals people write: achievements, projects, technologies, skills.
	const plural = noun.endsWith('y') ? `${noun.slice(0, -1)}ies` : `${noun}s`;
	return [noun, plural];
}

/**
 * The page's child collections with the ones the conversation names moved to
 * the front, newest mention first, the rest in declaration order behind them.
 *
 * The declaration order is a guess at what a page is visited for, and on a busy
 * role the budget holds only some of the children. A guess has to give way to
 * what the user said: a conversation about rewording a CV bullet was offered
 * the role's projects instead, and the assistant, holding no tool for the
 * bullet, sent the user to the page they were already on.
 *
 * Only a reorder. A child that is not named is still offered while it fits, and
 * nothing the page does not grant is added; the section matcher does that for
 * the rest of the profile.
 */
export function namedChildrenFirst(children: Capability[][], messages: string[]): Capability[][] {
	const normalized = messages.map((m) => ` ${m.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ')} `);
	const lastMention = (group: Capability[]): number => {
		const nouns = childNouns(resourceForCapability(group[0] as ProfileCapability));
		for (let i = normalized.length - 1; i >= 0; i--) {
			if (nouns.some((noun) => normalized[i].includes(` ${noun} `))) return i;
		}
		return -1;
	};

	const ranked = children.map((group, order) => ({ group, order, at: lastMention(group) }));
	return ranked
		.sort((a, b) => {
			if ((a.at === -1) !== (b.at === -1)) return a.at === -1 ? 1 : -1;
			return b.at - a.at || a.order - b.order;
		})
		.map(({ group }) => group);
}

/**
 * The child collections a turn could not offer, as a line for the model.
 *
 * Without it the model sees a section it has no tool for, finds it in the
 * profile manifest ("Role achievements. On their Work experience page."), and
 * does what that list tells it to: sends the user to that page, which on a role
 * page is the one they are on. The section is on this page; it lost a budget
 * race this turn, and naming it brings it in next turn (`namedChildrenFirst`).
 * Saying so is the honest answer, and the useful one.
 *
 * Only the children. A matched section that did not fit is elsewhere in the
 * profile, and the manifest's pointer is right for it.
 */
export function droppedChildrenNote(record: CapabilityRecord): string {
	const dropped = new Set<ProfileResourceName>();
	const admitted = new Set<ProfileResourceName>();
	for (const entry of record.entries) {
		if (entry.tier !== 'child' || entry.capability.startsWith('show_')) continue;
		const section = resourceForCapability(entry.capability as ProfileCapability);
		(entry.admitted ? admitted : dropped).add(section);
	}
	const names = [...dropped]
		.filter((section) => !admitted.has(section))
		.map((section) => PROFILE_RESOURCES[section].title.toLowerCase());
	if (names.length === 0) return '';

	return (
		`Also on this page, but not among your tools this turn because they did not fit: ` +
		`${names.join(', ')}. They are edited right here, so never send the user to another ` +
		`page for them. When the user wants one changed, write the new wording in your reply, ` +
		`and say you could not propose it this turn and that a message naming it (for instance ` +
		`"change that achievement") lets you.`
	);
}

/**
 * What an unlisted route gets. Same sources as PROFILE_SCOPE, but it says so
 * rather than saying nothing.
 *
 * Without this the fallback rendered an empty scope block, so on /home the
 * assistant knew what existed and had no idea where it was standing — the
 * silent-absence pattern the scope block was built to remove, reappearing one
 * level up in the thing that removes it. "I have not been told" is a fact and
 * beats an invented one; a route that wants better says so in the table.
 */
const UNKNOWN_PAGE_SCOPE: RouteScope = {
	...PROFILE_SCOPE,
	hint: {
		page:
			'a page of the app that has not been described to you — you can see who ' +
			'they are and what they have on record, but not what is on screen',
		subject: null
	}
};

/**
 * The applications list and its siblings: no single application in front of the
 * user, but every application is.
 *
 * These pages fell through to PROFILE_SCOPE, which meant the assistant could
 * see the applicant's projects and stories but not one of their applications —
 * so "compare my Acme and Northwind applications", asked on the page that lists
 * exactly those two, had nothing to answer from. The pipeline is the whole
 * content of these pages, so it gets the larger ceiling too (see
 * LIST_PIPELINE_BUDGET_CHARS): nothing here competes with it for room.
 */
const PIPELINE_SCOPE: RouteScope = {
	entity: null,
	sources: ['profile', 'application_pipeline', 'projects', 'stories', 'application_texts'],
	sourceOptions: {
		application_pipeline: { budgetChars: LIST_PIPELINE_BUDGET_CHARS }
	}
};

/** Everything known about an application in progress. */
const APPLICATION_SCOPE: RouteScope = {
	entity: 'application',
	param: 'id',
	sources: [
		'profile',
		'job',
		'application_activity',
		// How this application compares with the rest of the pipeline. Always on
		// rather than gated on the message looking comparative: "is this one even
		// worth the effort?" is a comparison containing no comparison words, and
		// the failure mode of gating is invisible to everyone.
		'application_pipeline',
		'projects',
		'stories',
		'application_texts'
	],
	// `full`, because on this page the history is the SUBJECT, not background.
	// The compact ceilings are sized for cover letters, which want the gist — and
	// the chat inherited them by default, so a 29k interview transcript reached
	// the assistant as 1.5k of head and tail. Asked what the interviewer had said
	// mid-call, it correctly answered that it could not see that part. This is
	// the distinction the compact/full split exists to draw; the chat was simply
	// on the wrong side of it.
	sourceOptions: { application_activity: { detail: 'full' } },
	// The job capabilities reach the attached job through `application.job_id`,
	// so a manually-created job can be corrected from the application it belongs
	// to without leaving the page. They drop out for scraped jobs.
	capabilities: [
		'edit_application_details',
		'update_application_status',
		'add_activity_record',
		'edit_job_details',
		'edit_job_description',
		'edit_job_skills'
	]
};

/**
 * Route → what the assistant can see there. Keys are route ids with SvelteKit
 * group segments stripped, matched longest-prefix-first, so a nested tab
 * (`/applications/[id]/texts`) inherits its parent's scope unless it declares
 * its own.
 */
/**
 * Orientation blocks every route gets, appended centrally rather than listed in
 * each scope.
 *
 * A scope that can forget them is a scope that will: the whole class of bug
 * these exist to kill is a route silently not requesting something. Listing
 * them per-scope would reproduce it one level up.
 *
 * `abilities` is the one that is not about this user at all — it is fixed text
 * about the product — and it belongs here for the same reason as the rest: the
 * page it is most needed on is the page that grants nothing, which is exactly
 * the page most likely to have been written without thinking about it.
 */
const ALWAYS: ContextSource[] = [
	'page_scope',
	'activity_manifest',
	'profile_edits',
	'abilities',
	// What they have told the assistant to keep to. Not about the page at all,
	// which is exactly why it cannot be left to each scope to request.
	'directives'
];

/**
 * The capabilities every route offers, whatever it is about.
 *
 * Only the standing directives. A preference is stated wherever the applicant
 * is standing, and the failure this answers — "I'll keep that in mind", with
 * nothing kept — happened in the Phase 0 eval on every page it was asked on,
 * including the two that grant nothing. Admitted beside the subject rather than
 * matched from the message, because a matcher that misses a phrasing brings
 * that failure straight back, silently.
 *
 * The cost is that no page is plain-text any more: every turn is a structured
 * one. Most pages were already — every profile section, both job pages, an
 * application — and the directive block is small.
 */
const EVERY_PAGE_CAPABILITIES: Capability[] = ['edit_directives'];

const ROUTE_SCOPES: Record<string, RouteScope> = {
	// Longest prefix wins, so /applications/[id] keeps its own scope. The
	// rest — the list itself, /active, /salary, /texts, /new — inherit this,
	// which is what each of them wants: every one is a view ACROSS applications.
	'/applications': {
		...PIPELINE_SCOPE,
		hint: {
			page: 'the list of their applications',
			subject: null
		}
	},
	'/applications/[id]': {
		...APPLICATION_SCOPE,
		hint: {
			page: "one application's own page, where its whole history is shown",
			subject: 'that application'
		}
	},
	'/applications/[id]/texts/[letterId]': {
		...APPLICATION_SCOPE,
		text: { kind: 'letter', param: 'letterId' },
		hint: {
			page: 'the page of one text on an application: a letter, an email or a cheat sheet',
			subject: 'that text, and the application it is for'
		}
	},
	'/applications/[id]/texts/questions/[qid]': {
		...APPLICATION_SCOPE,
		text: { kind: 'question', param: 'qid' },
		hint: {
			page: 'the page of one application question and their answer to it',
			subject: 'that answer, and the application it is for'
		}
	},
	'/jobs/[id]': {
		entity: 'job',
		param: 'id',
		// The posting, not an application to it — so no `application_activity`
		// even when one exists, because the history belongs to the application's
		// own page. Past application writing is still worth drawing on when the
		// user asks "should I apply?" or "how would I pitch this?".
		sources: ['profile', 'job', 'application_pipeline', 'projects', 'stories', 'application_texts'],
		capabilities: ['edit_job_details', 'edit_job_description', 'edit_job_skills'],
		// Whether they have applied is NOT part of this — see `jobApplicationNote`.
		hint: {
			page: "a job posting's own page",
			subject: 'that job'
		}
	},
	/**
	 * Browsing job listings. No job data on purpose — this is a decision, not the
	 * fallthrough it used to be.
	 *
	 * The page has its own search and filters, which do the narrowing better than
	 * a chat turn can, and the list runs to hundreds of rows where the
	 * applications list runs to a dozen. What the assistant would add here —
	 * judgement about which are worth the effort — is what the match score
	 * already does, per row, without being asked.
	 *
	 * A specific job is a different matter: /jobs/[id] gets that job in full.
	 */
	'/jobs': {
		...PROFILE_SCOPE,
		// Longest prefix wins, so this also covers /jobs/import and the config page
		// under it — which is where the preferences form lives and where the
		// Phase 0 eval asked for this change. /jobs/[id] declares its own scope and
		// deliberately does not get it: that page is about one posting, and a
		// standing preference is not something to propose while looking at one.
		capabilities: ['edit_match_config'],
		hint: {
			page:
				'the list of jobs they are browsing, which has its own search and ' +
				'filter controls for narrowing it down',
			subject: null
		}
	},
	/**
	 * The import pages: the automated searches, and the preferences every
	 * imported job is scored against. Same scope as /jobs, different hint —
	 * "change this" means the config here and the filters there.
	 */
	'/jobs/import': {
		...PROFILE_SCOPE,
		capabilities: ['edit_match_config'],
		hint: {
			page:
				'their job import setup — the automated searches, and the Match Config ' +
				'preferences every imported job is scored against',
			subject: null
		}
	},
	/**
	 * The dashboard. It gets the pipeline because "how is my search going?" is
	 * the question this page exists to answer, and without it the assistant could
	 * see that applications existed (the manifest lists them) but nothing about
	 * where any of them stood.
	 */
	'/home': {
		...PROFILE_SCOPE,
		sources: [...PROFILE_SCOPE.sources, 'application_pipeline'],
		hint: {
			page: 'their dashboard, the overview of how their search is going',
			subject: null
		}
	},
	// Same scope object, deliberately different hints: both pages want the
	// applicant and their material, and a bare question means something
	// different on each.
	'/profile/cheat-sheets': {
		...PROFILE_SCOPE,
		hint: {
			page: 'their interview cheat sheets, the ones for every interview rather than one application',
			subject: null
		}
	},
	// The three texts of the profile, each with the evidence its own editor
	// draws on. A story is left out of its own: what it says is in the prompt.
	'/profile/stories/[id]': {
		entity: null,
		sources: ['profile', 'projects', 'application_texts'],
		text: { kind: 'story', param: 'id' },
		hint: {
			page: 'the page of one of their STAR interview stories',
			subject: 'that story'
		}
	},
	'/profile/cheat-sheets/[id]': {
		entity: null,
		sources: ['profile', 'projects', 'stories', 'application_texts'],
		text: { kind: 'cheat_sheet', param: 'id' },
		hint: {
			page: 'the page of one interview cheat sheet, for every interview rather than one application',
			subject: 'that cheat sheet'
		}
	},
	'/profile/posts/[id]': {
		...PROFILE_SCOPE,
		text: { kind: 'post', param: 'id' },
		hint: {
			page: 'the page of one blog post for their portfolio site',
			subject: 'that post'
		}
	},
	'/profile': {
		...PROFILE_SCOPE,
		hint: {
			page: 'their own profile — the material they apply with, not any one application',
			subject: null
		}
	},
	/**
	 * Basic Info, where the profile row's own texts are edited by hand. Only
	 * here: the capability shows all five texts and their translations in full,
	 * which a section page already near its budget cannot also carry, and the
	 * ability manifest names this page everywhere else.
	 */
	'/profile/edit': {
		...PROFILE_SCOPE,
		capabilities: ['edit_profile'],
		hint: {
			page:
				'their Basic Info: name, contact details, and the title, headline, summary ' +
				'and About Me at the top of their profile',
			subject: null
		}
	},
	...PROFILE_SECTION_SCOPES
};

/** Drop `(group)` segments so route ids match the table above. */
export function normalizeRouteId(routeId: string | null | undefined): string {
	if (!routeId) return '';
	return routeId
		.split('/')
		.filter((seg) => !(seg.startsWith('(') && seg.endsWith(')')))
		.join('/');
}

/** Longest matching prefix wins, so nested tabs inherit their parent's scope. */
export function scopeForRoute(routeId: string | null | undefined): RouteScope {
	const normalized = normalizeRouteId(routeId);
	let best: RouteScope | null = null;
	let bestLength = -1;
	for (const [prefix, scope] of Object.entries(ROUTE_SCOPES)) {
		if (
			(normalized === prefix || normalized.startsWith(prefix + '/')) &&
			prefix.length > bestLength
		) {
			best = scope;
			bestLength = prefix.length;
		}
	}
	return best ?? UNKNOWN_PAGE_SCOPE;
}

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
