/**
 * What each page is about, and what the assistant may do there.
 */
import type { ContextSource, SourceOptions } from '../generation-context';
import { LIST_PIPELINE_BUDGET_CHARS } from '../application-pipeline';
import type { PageScope } from '../page-scope';
import type { TextKind } from '#lib/server/texts/profile-texts.ts';
import type { Capability } from '../capabilities';
import {
	PROFILE_RESOURCE_NAMES,
	PROFILE_RESOURCES,
	type ProfileResourceName
} from '#lib/server/profile/resources.ts';
import { verbsFor } from '../profile-capabilities';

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
export function sectionCapabilities(resource: ProfileResourceName): Capability[] {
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
export const ALWAYS: ContextSource[] = [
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
export const EVERY_PAGE_CAPABILITIES: Capability[] = ['edit_directives'];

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
	 * About You and Basic Info, where the profile row's own texts are edited by
	 * hand. Only here: the capability shows all six texts and their translations in full,
	 * which a section page already near its budget cannot also carry, and the
	 * ability manifest names the page everywhere else.
	 */
	'/profile/about': {
		...PROFILE_SCOPE,
		capabilities: ['edit_profile'],
		hint: {
			page:
				'the texts about them: title, subtitle, headline, summary, About Me, and Looking For ' +
				'(what they want in their next job)',
			subject: null
		}
	},
	'/profile/edit': {
		...PROFILE_SCOPE,
		capabilities: ['edit_profile'],
		hint: {
			page:
				'their Basic Info: photo, name, contact details and links. The texts of their ' +
				'profile, title included, are on About You',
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
