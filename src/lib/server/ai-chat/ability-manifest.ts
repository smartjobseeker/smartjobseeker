/**
 * Everything the assistant can ever propose, and the parts of the product it
 * cannot touch at all.
 *
 * ## Why this exists
 *
 * `profile-edit-manifest.ts` answers this question for one half of one feature
 * — which parts of a profile are editable at all, so that "not from here, open
 * your Languages page" replaces a confident no. The same gap is open on every
 * other axis, and it is structural rather than accidental: the chat is
 * page-scoped by construction. `chat-context.ts` resolves capabilities from the
 * route, `tieredCapabilities` gives up what does not fit, and
 * `matchedCapabilities` admits a section only when the conversation names one of
 * its rows. A question that names no row — "what can you do?", "can you fix my
 * CV?", "can you help me with interviews?" — therefore matches nothing, and is
 * answered from whichever verbs that one page happens to grant.
 *
 * That answer is locally correct and globally wrong, and it errs in the
 * expensive direction: it under-reports, confidently, and the user believes it.
 *
 * So this block states the whole of it, on every page:
 *
 *  - every change that can ever be proposed, with where it becomes possible;
 *  - the parts of the product that are not changes at all, which the assistant
 *    cannot run and should NAME rather than deny.
 *
 * It grants nothing. Same rule as the profile manifest: what may actually be
 * proposed here is the capability block, resolved from the route and
 * re-authorized per turn. This is what makes the refusal useful.
 *
 * ## Derived where there is a registry, written where there is not
 *
 * The verbs come from `CAPABILITIES` and are grouped by `ENTITY_TARGETING` —
 * the same registry that decides how an MCP call names a job or an application,
 * because "which entity does this capability act on" has exactly one answer and
 * should have exactly one home. Adding a capability adds a line here, carrying
 * the same title the proposal card shows. That is the whole reason not to write
 * this half as prose.
 *
 * `APP_AREAS` is the half with no registry — the app's own map of itself is a
 * sidebar and a route tree, neither importable from here — so it is written
 * down. What keeps it honest is `ability-manifest.test.ts`, which resolves every
 * path against `src/routes`: an area that is renamed or removed fails a test
 * instead of sending the user to a 404. The same file reads
 * the sidebar and fails on a link that neither list here names, so a page added
 * to the navigation is caught too. A page reached some other way (Devices, Add
 * Jobs) is still only here because somebody wrote it down.
 */

import { CAPABILITIES, type Capability } from './capabilities';
import { PROFILE_CAPABILITY_NAMES, verbsFor } from './profile-capabilities';
import { PROFILE_RESOURCES, PROFILE_RESOURCE_NAMES } from '#lib/server/profile/resources.ts';
import { targetingFor } from '#lib/server/mcp/entities.ts';
import { isTextCapability } from './text-version-capabilities';
import { isTextCommitCapability } from './text-commit-capabilities';
import { isTextCreateCapability } from './text-create-capabilities';
import { isReorderCapability } from './reorder-capabilities';
import { isDeleteCapability } from './delete-capabilities';
import { isTagCapability } from './tag-capabilities';
import { isVersionCapability } from './version-capabilities';
import { isProjectImageCapability } from './project-image-capabilities';
import { isRelatedLinkCapability } from './related-link-capabilities';
import { isPeopleCapability } from './people-capabilities';
import { MATCH_CONFIG_CAPABILITY_NAMES } from './match-config-capability';
import { isBasicInfoCapability } from './basic-info-capability';
import { BASIC_INFO_PAGE } from '#lib/server/profile/basic-info.ts';
import { DIRECTIVE_CAPABILITY_NAMES, DIRECTIVES_PAGE } from './directive-capability';

/** One area of the app, as the navigation names it. */
export interface AppArea {
	/** As the sidebar labels it, so that naming it here and pointing at it agree. */
	name: string;
	/** Route path, normalized the way `PROFILE_RESOURCES` normalizes one: no `(group)` segments. */
	path: string;
	/** What happens there, in one clause. Long enough to be useful, short enough to stay true. */
	what: string;
}

/**
 * What the app does that the assistant does not.
 *
 * Deliberately NOT a list of every page. A page the assistant can already act on
 * is covered by its capabilities, and repeating it here would spend the budget
 * to blur the one distinction this block is for. What belongs here is the work
 * that has no capability and never will — scraping, generating documents,
 * exporting, settings — because that is what the assistant currently answers by
 * implying it does not exist.
 */
export const APP_AREAS: readonly AppArea[] = [
	{
		name: 'Job Import',
		path: '/jobs/import',
		what: "automated searches that drive each job platform's own search page and import what they find"
	},
	{
		name: 'Add Jobs',
		path: '/jobs/import/add',
		what: 'adding postings they found themselves, pasted or from a file'
	},
	{
		name: 'Devices',
		path: '/jobs/import/devices',
		what: 'setting up or sharing the computer their searches run on'
	},
	{
		name: 'Email Digest',
		path: '/jobs/import/notifications',
		what: 'when their top matches are mailed to them'
	},
	{
		name: 'Application documents',
		path: '/applications',
		what: "CVs tailored to a job, made by the app on the application's own tabs"
	},
	{
		name: 'Stories',
		// No page of their own: a story shows on the role or project it is about.
		path: '/profile/work-experience',
		what: "STAR interview stories, on each role's page"
	},
	{
		name: 'Cheat Sheets',
		path: '/profile/cheat-sheets',
		what: 'cheat sheets for every interview'
	},
	{
		name: 'Salary Prep',
		path: '/applications/salary',
		what: 'what a rate or a salary would leave them, before they answer the question'
	},
	{
		name: 'Portfolio Site',
		path: '/profile/portfolio',
		what: 'a website of their own from this profile'
	},
	{
		name: 'Media',
		path: '/profile/media',
		what: 'the pictures their profile uses'
	},
	{
		name: 'Posts',
		path: '/profile/posts',
		what: 'blog posts for their portfolio site'
	},
	{
		name: 'Resumes & CVs',
		path: '/profile/resume',
		what: 'CV versions, templates and PDF export'
	},
	{
		name: 'Share Links',
		path: '/profile/share',
		what: 'public and private links to a CV version'
	},
	{
		name: 'Import & Export',
		path: '/data/profile-import',
		what: 'moving a whole profile in or out as a file'
	},
	{
		name: 'Profile Settings',
		path: '/data/settings',
		what: 'deleting a profile and everything on it'
	},
	{
		name: 'Recent Changes',
		path: '/data/ai-changes',
		what: 'every change you proposed, whether they applied it, and undo'
	},
	{
		name: 'Connected Apps',
		path: '/data/connected-apps',
		what: 'keys that let an outside AI assistant reach this profile'
	},
	{
		name: 'Privacy',
		path: '/data/privacy',
		what: 'whether page statistics may be linked to them'
	},
	{
		name: 'Delete Account',
		path: '/data/delete',
		what: 'closing the account and removing its data'
	},
	{
		name: 'Account Settings',
		path: '/settings',
		what: 'email address, password, two-step sign-in, timezone'
	},
	{
		name: 'Plan & Usage',
		path: '/billing',
		what: 'their plan, what it has left, extra usage'
	},
	{
		name: 'Contacts',
		path: '/contacts',
		what: 'people they share devices with'
	},
	{
		name: 'Guide',
		path: '/guide',
		what: 'how the product works, written for them'
	},
	{
		name: 'Send Feedback',
		path: '/feedback',
		what: 'questions, bugs and ideas for the people who run this, and their answers'
	}
];

/**
 * The pages the assistant does act on, for the map of the app `read_guide`
 * returns. Not in this block: its capability lines name them already.
 */
export const ACTED_ON_AREAS: readonly AppArea[] = [
	{ name: 'Overview', path: '/home', what: 'how their search is going' },
	{ name: 'Jobs', path: '/jobs', what: 'every job they have, with its match score' },
	{
		name: 'Match Config',
		path: '/jobs/import/config',
		what: 'work types, levels and places a job is matched on'
	},
	{
		name: 'Applications',
		path: '/applications/active',
		what: 'each application, its stage and everything that happened on it'
	},
	{
		name: 'Profile Data',
		path: '/profile/edit',
		what: 'experience, education, skills, projects, languages, references, certificates'
	},
	{
		name: 'Directives',
		path: '/data/directives',
		what: 'what they asked to be kept to in anything written for them'
	}
];

/**
 * The capabilities that are not generated from a profile section, minus the
 * ones the chat cannot reach.
 *
 * This manifest describes what the ASSISTANT can do. The text-version verbs are
 * in the registry because MCP writes through it, and the chat has two of the
 * five, for a letter and an answer on their own page (open-text.ts). Those two
 * have one line of their own below. Listing the other three here would promise
 * the chat a verb it can never offer — the opposite of the gap this block
 * exists to close, and worse than it, because "your app cannot do that" sends
 * someone looking while "I can do that" does not. Their pages are named in
 * APP_AREAS, which is the honest answer.
 *
 * The commit verbs (`use_<kind>_version`) drop out on exactly those terms.
 * Their button is the one in that same editor, three lines under the version it
 * commits, so a chat offering to press it is offering to do the thing the
 * applicant is already looking at.
 *
 * So do the create verbs (`add_<kind>`), which were listed here by accident
 * until 2026-11-03. They resolve against an application or the profile, so the
 * grouping put "Start a new letter" on an application's page, but no route
 * grants one, and the chat that read that line had no such verb to offer. In
 * the app, starting a text is that page's own New button.
 */
function isMatchConfigCapability(capability: Capability): boolean {
	return (MATCH_CONFIG_CAPABILITY_NAMES as string[]).includes(capability);
}

function isDirectiveCapability(capability: Capability): boolean {
	return (DIRECTIVE_CAPABILITY_NAMES as string[]).includes(capability);
}

function entityCapabilities(): Capability[] {
	const generated = new Set<string>(PROFILE_CAPABILITY_NAMES);
	// A reorder, a delete, a tag change, the version verbs and the text creates
	// are MCP-only: no page offers them to the chat, so naming them here would
	// promise a verb it is never given. See `reorder-capabilities.ts`,
	// `delete-capabilities.ts`, `tag-capabilities.ts`, `version-capabilities.ts`
	// and `text-create-capabilities.ts`. So are a project's picture verbs
	// (`project-image-capabilities.ts`) and an entry's related links
	// (`related-link-capabilities.ts`) and the people on an application
	// (`people-capabilities.ts`), and `add_jobs`, whose door in the app
	// is the Add Jobs page (`add-jobs-capability.ts`).
	return (Object.keys(CAPABILITIES) as Capability[]).filter(
		(c) =>
			!generated.has(c) &&
			!isTextCapability(c) &&
			!isTextCommitCapability(c) &&
			!isTextCreateCapability(c) &&
			!isReorderCapability(c) &&
			!isDeleteCapability(c) &&
			!isTagCapability(c) &&
			!isVersionCapability(c) &&
			!isProjectImageCapability(c) &&
			!isRelatedLinkCapability(c) &&
			!isPeopleCapability(c) &&
			c !== 'add_jobs'
	);
}

/**
 * The hand-written verbs, grouped by the thing they act on.
 *
 * Anything `ENTITY_TARGETING` does not know about is kept rather than dropped —
 * see the `other` bucket in `formatAbilityManifest`. A capability that exists and
 * is missing from this block is the exact failure the block was written to stop,
 * so a new one appears here unlabelled rather than not at all.
 */
function byEntity(): {
	job: string[];
	application: string[];
	settings: string[];
	basicInfo: string[];
	everywhere: string[];
	other: string[];
} {
	const groups = {
		job: [] as string[],
		application: [] as string[],
		settings: [] as string[],
		basicInfo: [] as string[],
		everywhere: [] as string[],
		other: [] as string[]
	};
	for (const capability of entityCapabilities()) {
		// A settings capability targets no entity, so `targetingFor` cannot place
		// it and it would fall into `other` — rendered as "Elsewhere", which is the
		// one thing this block exists not to say. It gets a line naming its page.
		if (isMatchConfigCapability(capability)) {
			groups.settings.push(CAPABILITIES[capability].title);
			continue;
		}
		// The profile row's own texts: the same shape, one page and no entity.
		if (isBasicInfoCapability(capability)) {
			groups.basicInfo.push(CAPABILITIES[capability].title);
			continue;
		}
		// Offered on every page, so it has no page to name — and "Elsewhere" is
		// wrong for it for the same reason as for the settings row.
		if (isDirectiveCapability(capability)) {
			groups.everywhere.push(CAPABILITIES[capability].title);
			continue;
		}
		const entity = targetingFor(capability)?.entity;
		groups[entity === 'job' || entity === 'application' ? entity : 'other'].push(
			CAPABILITIES[capability].title
		);
	}
	return groups;
}

/** Sections where `hide` and `show` are real writes rather than ones that change nothing. */
function hideableSections(): string[] {
	return PROFILE_RESOURCE_NAMES.filter((name) =>
		verbsFor(name).some((verb) => verb.startsWith('hide_'))
	).map((name) => PROFILE_RESOURCES[name].title);
}

/** Human list: "a, b and c". */
function join(parts: string[]): string {
	if (parts.length <= 1) return parts[0] ?? '';
	return `${parts.slice(0, -1).join(', ')} and ${parts[parts.length - 1]}`;
}

export function formatAbilityManifest(areas: readonly AppArea[] = APP_AREAS): string {
	const groups = byEntity();
	const hideable = hideableSections();

	const lines = [
		groups.job.length
			? `- On a job's own page: ${groups.job.join(' · ')}. Only for a job they ` +
				`entered by hand — an imported posting is a capture of someone else's page, so ` +
				`it is read-only and no capability for it appears.`
			: '',
		groups.application.length
			? `- On an application's own page: ${groups.application.join(' · ')}.`
			: '',
		`- On a letter's or an answer's own page there: write a new version of it.`,
		`- On each profile page listed above: correct or add an entry. Hiding or ` +
			`unhiding one is offered on ${join(hideable)} only.`,
		groups.basicInfo.length
			? `- On ${BASIC_INFO_PAGE.name} (${BASIC_INFO_PAGE.path}): ` +
				`${groups.basicInfo.join(' · ')}. Not their name or contact details.`
			: '',
		// Short on purpose: this block ships on every turn on every page, and its
		// size is ratcheted. What the config cannot do is stated here in one
		// clause because that is the sentence the model got wrong with no
		// capability in reach (Phase 0 C1 sent the user to Match Config to add
		// "excluded keywords or industries", which has never existed). The full
		// version lives in the capability's own contract, which renders only
		// where the capability is live.
		groups.settings.length
			? `- On /jobs and Match Config (/jobs/import/config): ${groups.settings.join(' · ')} ` +
				`(work types, levels, remote or on-site, places). No industry, keyword ` +
				`or salary filter exists.`
			: '',
		groups.everywhere.length
			? `- On every page: ${groups.everywhere.join(' · ')} — what they want kept to ` +
				`from now on. Listed on ${DIRECTIVES_PAGE.name} (${DIRECTIVES_PAGE.path}).`
			: '',
		groups.other.length ? `- Elsewhere: ${groups.other.join(' · ')}.` : ''
	].filter(Boolean);

	return [
		'## Everything you can do, and where',
		'',
		'What you can propose on THIS page is the section headed',
		'"Changes you can propose" — absent entirely when this page allows nothing.',
		'The list below is what you can propose *anywhere*. Something on it that is',
		'not on that one is a page to send them to, never a thing to tell them is',
		'impossible.',
		'',
		...lines,
		'',
		// Measured, on the exact question this block exists to answer. Asked "what
		// can you do?" from a page granting nothing, the model wrote a two-column
		// summary and filed "move an application to Interviewing" under the second
		// heading — a capability it holds, described as something the user does
		// alone. Asked the same thing *directly* ("can you move one of my
		// applications?") it answers correctly, so the failure is in sorting a
		// summary rather than in knowing the answer, and it needs saying here.
		'Asked what you can do, the two lists in this block are not one list. Every',
		'entry above is something you CAN do, named with the page it needs. Putting',
		'one of them below is wrong: "not from here — open that application and ask',
		'me again" is the answer, never "that one is yours to do".',
		'',
		'## What the app does that you do not',
		'',
		'You cannot run any of these and none of them is a change you can propose.',
		`Name the page and let them do it — that is a real answer, and "I can't do`,
		'that" is not.',
		'',
		...areas.map((area) => `- ${area.name} (${area.path}) — ${area.what}.`),
		'',
		// For the chat with no tools as much as for the agent, whose own prompt
		// names read_guide. A model asked how this app works answers from how apps
		// like it usually work, and says it with the same confidence.
		'Never guess how the app itself works. What you do not know about it is in',
		'the Guide, or a question for Send Feedback: say so and link the page.'
	].join('\n');
}

/**
 * Fixed text, so no profile is read and nothing can fail. Async only to match
 * every other source's shape — see the `render` contract in
 * generation-context.ts.
 */
export async function abilityManifestText(): Promise<string> {
	return formatAbilityManifest();
}
