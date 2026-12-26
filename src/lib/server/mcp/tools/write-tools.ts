/**
 * The tools that write, built from the capability registry.
 */
import { CAPABILITIES, type Capability } from '#lib/server/ai-chat/capabilities.ts';
import { PROFILE_CAPABILITY_NAMES } from '#lib/server/ai-chat/profile-capabilities.ts';
import {
	isReorderCapability,
	REORDER_CAPABILITY_NAMES
} from '#lib/server/ai-chat/reorder-capabilities.ts';
import {
	DELETE_CAPABILITY_NAMES,
	isDeleteCapability
} from '#lib/server/ai-chat/delete-capabilities.ts';
import {
	isTagCapability,
	libraryVersions,
	TAG_CAPABILITY_NAMES
} from '#lib/server/ai-chat/tag-capabilities.ts';
import { ENTITY_CAPABILITY_NAMES, targetingFor } from '../entities';
import { isVersionCapability } from '#lib/server/ai-chat/version-capabilities.ts';
import { isTextCommitCapability } from '#lib/server/ai-chat/text-commit-capabilities.ts';
import { projectImageAlwaysAsks } from '#lib/server/ai-chat/project-image-capabilities.ts';
import { relatedLinkAlwaysAsks } from '#lib/server/ai-chat/related-link-capabilities.ts';
import { peopleAlwaysAsks } from '#lib/server/ai-chat/people-capabilities.ts';
import { START_IMPORT_TASKS } from '#lib/server/ai-chat/start-import-capability.ts';
import {
	TEXT_CREATE_CAPABILITY_NAMES,
	isTextCreateCapability,
	kindForTextCreateCapability,
	textCreateOwner
} from '#lib/server/ai-chat/text-create-capabilities.ts';
import { TEXT_KINDS } from '#lib/server/texts/profile-texts.ts';
import {
	PROFILE_RESOURCES,
	type ProfileResource,
	type ProfileResourceName
} from '#lib/server/profile/resources.ts';
import { parentNames, type ProfileActor } from '#lib/server/profile/write.ts';
import {
	parseTranslationField,
	translatedLocales
} from '#lib/server/profile/section-translations.ts';
import { localeLabel } from '#lib/resume-translations.ts';
import type { FieldKind } from '#lib/server/utils/field-kinds.ts';
import { MATCH_CONFIG_CAPABILITY_NAMES } from '#lib/server/ai-chat/match-config-capability.ts';
import { BASIC_INFO_CAPABILITY_NAMES } from '#lib/server/ai-chat/basic-info-capability.ts';
import { DIRECTIVE_CAPABILITY_NAMES } from '#lib/server/ai-chat/directive-capability.ts';
import { REPEATED_CONTRACT_TEXT } from '#lib/server/ai-chat/contract-rules.ts';
import { annotationsFor } from '../tiers';
import { sectionFor } from '../generic';
import { type McpTool, PROFILE_ID_PROPERTY, RATIONALE_PROPERTY } from './types';

/**
 * The capabilities that MAKE a row rather than reaching one, and name nothing.
 *
 * A third group because they fit neither of the others: they are hand-written,
 * so they are not generated from PROFILE_RESOURCES, and they take no id, so
 * they are not in ENTITY_TARGETING. `writeTool` and `resolveTarget` already
 * branch on `add_` for exactly this shape — a profile add names nothing either —
 * so the only thing missing was the listing.
 *
 * Filtered rather than listed, because a create is only in this group while
 * nothing owns its row but the profile. `add_letter` and `add_question` start
 * a row under an application, so they name one, and `entities.ts` has already
 * put them in ENTITY_CAPABILITY_NAMES — listing them here as well would offer
 * the same tool twice.
 */
const CREATE_CAPABILITY_NAMES: Capability[] = [
	'add_application',
	'add_jobs',
	'add_import_task',
	...TEXT_CREATE_CAPABILITY_NAMES.filter((capability) => !targetingFor(capability))
];

/**
 * Which capabilities this server exposes: all of them.
 *
 * The profile ones are generated and reach rows this profile owns; the entity
 * ones are hand-written and reach a job or an application through
 * `entities.ts`; the create ones make a row that did not exist. Nothing in the
 * registry is held back now — which is worth stating, because for one release
 * something was. The reorder, delete and tag verbs go the other way: they are
 * here and in no chat scope, because a person in the app drags a list, clicks a
 * tag or presses Delete on the page (see `reorder-capabilities.ts`,
 * `delete-capabilities.ts` and `tag-capabilities.ts`).
 */
export const MCP_CAPABILITIES: Capability[] = [
	...PROFILE_CAPABILITY_NAMES,
	...ENTITY_CAPABILITY_NAMES,
	...CREATE_CAPABILITY_NAMES,
	...MATCH_CONFIG_CAPABILITY_NAMES,
	...BASIC_INFO_CAPABILITY_NAMES,
	...DIRECTIVE_CAPABILITY_NAMES,
	...REORDER_CAPABILITY_NAMES,
	...DELETE_CAPABILITY_NAMES,
	...TAG_CAPABILITY_NAMES,
	// On the profile, and named by none of the groups above: it takes several tasks.
	START_IMPORT_TASKS,
	// The other three version verbs name a version by id, so they are in
	// ENTITY_CAPABILITY_NAMES with their targeting; making one names none.
	'add_resume_version'
];

// The four version verbs are already in ENTITY_CAPABILITY_NAMES: they name a
// row by id, so their targeting lives in `entities.ts` beside the job's and the
// application's. A kind added there without targeting would ship a tool whose
// id argument does not exist — asserted in tools.test.ts rather than here,
// because a check that throws at module load takes the whole server with it.
// The four commit verbs (`use_<kind>_version`) arrive the same way and for the
// same reason: they name one of that text's versions and reach the text by id.

export function isMcpCapability(name: string): name is Capability {
	return (MCP_CAPABILITIES as string[]).includes(name);
}

function jsonType(kind: FieldKind, clearable = true): Record<string, unknown> {
	const type = (base: string) => (clearable ? [base, 'null'] : base);
	switch (kind) {
		case 'int':
			return { type: type('integer') };
		case 'stringArray':
			return { type: type('array'), items: { type: 'string' } };
		case 'intArray':
			return { type: type('array'), items: { type: 'integer' } };
		case 'date':
			return { type: type('string'), description: 'YYYY-MM-DD' };
		case 'url':
			return { type: type('string'), description: 'An http(s) address' };
		case 'boolean':
			return { type: type('boolean') };
		default:
			return { type: type('string') };
	}
}

/**
 * A contract without the paragraphs the server's instructions say once
 * (ai-chat/contract-rules.ts). Exact text, so a paragraph reworded in a
 * contract stays put rather than half of it going.
 */
function withoutRepeatedText(contract: string): string {
	let out = contract;
	for (const text of REPEATED_CONTRACT_TEXT) {
		out = out.split(`\n\n${text}`).join('').split(text).join('');
	}
	return out;
}

/**
 * The parent list a parent-owned capability's contract promises, rendered.
 *
 * Every such field says to name one "exactly as one of the groups listed
 * below". The chat surface earns that sentence: it prints a capability's
 * contract next to the state block `renderState` builds, so there is a list
 * below it. This server rendered the contract alone, and the sentence pointed
 * at nothing — leaving an agent to guess a name, be refused, and read the list
 * out of the refusal. For a parent whose label is truncated for width, that
 * refusal was the ONLY place the exact matchable string ever appeared.
 *
 * The labels come from `parentNames`, which is what `findParentNamed` matches
 * against. That shared call is the whole point: a list built here from `name`
 * columns would print "Backend" where the matcher wants "Backend (Python /
 * Django)", and would be a second thing to keep in step with the first.
 *
 * One read per distinct parent SECTION, not per capability — seven sections
 * hang off four parents, and `add_` and `edit_` of each want the same list.
 */
async function parentBlocksFor(
	actor: ProfileActor,
	capabilities: Capability[]
): Promise<Map<Capability, string>> {
	const reads = new Map<ProfileResourceName, Promise<string[]>>();
	const wanted: {
		capability: Capability;
		section: ProfileResourceName;
		parent: ProfileResourceName;
		field: string;
	}[] = [];

	for (const capability of capabilities) {
		const section = sectionFor(capability);
		if (!section) continue;

		const resource = PROFILE_RESOURCES[section];
		if (resource.owner.via !== 'parent') continue;

		// By the field rather than by the section, because a hide carries no
		// fields: it names a row by `entry_id` and has no parent to resolve, so
		// printing its parents would be a block it can do nothing with.
		const field = `${section}.${resource.owner.nameField}`;
		if (!(field in CAPABILITIES[capability].fields)) continue;

		if (!reads.has(resource.owner.parent)) {
			reads.set(resource.owner.parent, parentNames(resource, actor));
		}
		wanted.push({ capability, section, parent: resource.owner.parent, field });
	}

	const resolved = new Map(
		await Promise.all([...reads].map(async ([parent, rows]) => [parent, await rows] as const))
	);

	return new Map(
		wanted.map(({ capability, section, parent, field }) => [
			capability,
			renderParents(
				PROFILE_RESOURCES[parent],
				section,
				field,
				resolved.get(parent) ?? [],
				capability.startsWith('add_')
			)
		])
	);
}

/**
 * What to say about a parent field, given the labels it may name.
 *
 * The "character for character" is not padding. A label is built to be
 * distinguishing rather than to be pretty — a note in brackets separates two
 * groups both called "Backend" — and a long one is cut to width with an
 * ellipsis. The matcher compares the whole label, so that ellipsis is part of
 * the string an agent has to send back, and every instinct it has says to treat
 * a trailing "…" as something omitted for display and to write out the name it
 * abbreviates. That guess is refused.
 */
export function renderParents(
	parent: ProfileResource,
	section: ProfileResourceName,
	field: string,
	labels: string[],
	isAdd: boolean
): string {
	// An add's contract points "below" twice — once at the parents, once at the
	// rows already there, so it can ask for neither a bad group nor a duplicate.
	// Only the first is rendered here: the parents are a bounded list and naming
	// one wrong is a refusal, where the inventory is unbounded (a hundred skills
	// on one profile) and naming a duplicate is a card the applicant declines.
	// Paying for the second on every tools/list, in a description clients cache
	// for the session, buys a staler answer than the read that is one call away.
	const inventory = isAdd
		? `\n\nFor what they already have — the other list this contract mentions — ` +
			`call read_profile_section with section "${section}".`
		: '';

	if (labels.length === 0) {
		return (
			`They have no ${parent.label} to file one under yet, so nothing can go here ` +
			`until one exists. Propose adding a ${parent.label} first.`
		);
	}

	return (
		`The ${parent.label} entries "${field}" may name. Copy one exactly as ` +
		`written, character for character: anything in brackets is part of the name ` +
		`and is what tells two entries of the same name apart, and a trailing "…" is ` +
		`part of the string too rather than a sign that something was left out.\n\n` +
		labels.map((label) => `  - ${label}`).join('\n') +
		inventory
	);
}

/**
 * The MCP-only half of an add's contract: where to read what it might duplicate.
 *
 * The contracts are shared with the chat, which shows that inventory under the
 * block via `renderState`. A tool description has no "below", so an add whose
 * contract says to check what exists has to be told what to call — the same
 * sentence `renderParents` appends for a profile add, for the same reason.
 */
function inventoryHintFor(capability: Capability): string | undefined {
	if (capability === 'add_application') {
		return 'For what they already have — the list this contract says to check — call list_applications.';
	}
	// The text creates say the same "listed below" and had nothing below them
	// either. One call answers all of them: `list_texts` takes a kind, and for a
	// letter or a question an application_id, which is the scope its duplicate
	// check uses.
	if (isTextCreateCapability(capability)) {
		const kind = kindForTextCreateCapability(capability);
		const scope = textCreateOwner(kind) === 'application' ? ' and that application_id' : '';
		// The chat has no list of entries to link either, and does not offer
		// these verbs; over this server the ids are one read away.
		const about = TEXT_KINDS[kind].create.about;
		return (
			`For what they already have — the list this contract says to check — ` +
			`call list_texts with kind "${kind}"${scope}.` +
			(about
				? ` ${
						about.idSource ??
						`The id in "${about.idField}" is the one read_profile_section gives ` +
							`for the section named in "${about.kindField}".`
					}`
				: '')
		);
	}
	return undefined;
}

/**
 * The MCP-only half of a tag verb's contract: the versions a tag may name.
 *
 * The contract says a version is checked against the versions they have. This
 * is that list, so an agent can name one right the first time rather than read
 * it out of a refusal. One read per tools/list, shared by every tag verb.
 */
export function renderVersions(versions: string[]): string {
	return versions.length > 0
		? `The versions a tag may name, spelled as written here:\n\n` +
				versions.map((version) => `  - ${version}`).join('\n')
		: `They have no versions yet, so the only tags are "resume", "cv" and ` +
				`"portfolio", each with or without a "!".`;
}

/**
 * Where an edit tool points for the one column it cannot write.
 *
 * The edit contracts are shared with the chat, where no tag verb is offered, so
 * they still say to send the applicant to the page for their tags. Over this
 * server there is a tool for it, and without this line an agent reads the
 * contract's refusal as the last word.
 *
 * Only when that tool is in the same list. The chat builds its tools here too,
 * and printed this line under every edit while binding no tag verb at all:
 * an agent told to call a tool it does not have.
 */
function tagHintFor(capability: Capability, offered: Capability[]): string | undefined {
	if (!capability.startsWith('edit_')) return undefined;
	const verb = `tag_${sectionFor(capability)}`;
	return isTagCapability(verb) && offered.includes(verb)
		? `Over this server "tags" does have a tool of its own: ${verb}, which asks for ` +
				`their approval.`
		: undefined;
}

/**
 * A translation field, described where an agent reads it: on the property, and
 * once on the tool.
 *
 * The chat explains these once, in its preamble. A tool has no preamble — this
 * server renders `contract` alone — so the rule travels with the tool, and only
 * to a profile that writes in the language, since the property is not listed
 * for anyone else.
 *
 * Once per tool rather than once per field. The whole rule on every property
 * came to 370 characters a field, six times on a project's tools, and the chat
 * sends every tool on the page each round: on one role page that repetition was
 * 8,000 characters of a 61,000-character tool list, and the list's size is what
 * decides which of the page's sections the agent is offered at all.
 */
function translationProperty(base: string, locale: string): Record<string, unknown> {
	const language = localeLabel(locale);
	return {
		type: ['string', 'null'],
		description: `"${base}" as their ${language} CV prints it. null removes it.`
	};
}

/** The rule every translation field on one tool shares; see `translationProperty`. */
function translationRule(locales: string[]): string {
	const suffixes = locales.map((locale) => `".${locale}" (${localeLabel(locale)})`).join(' or ');
	return (
		`The fields ending in ${suffixes} are what their CV in that language prints in ` +
		`place of the field of the same name. When you change a field, change its ` +
		`translation too, or that CV keeps the old text. Write it as it would be written ` +
		`in that language rather than word for word, keeping names and technical terms. ` +
		`null removes one, and the English prints there instead.`
	);
}

export function writeTool(
	capability: Capability,
	parents?: string,
	languages: string[] = [],
	saidOnce = false
): McpTool {
	const def = CAPABILITIES[capability];
	const isAdd = capability.startsWith('add_');
	const isSwitch = capability.startsWith('hide_') || capability.startsWith('show_');
	// The verbs that are Tier 2 whatever the row holds: a hide or a show moves an
	// entry off or back onto every document, a tag change does the same for one
	// of them, a reorder rearranges a list the applicant ordered by hand, a delete
	// removes an entry for good, and a commit replaces a text they are going to
	// send. Every other capability's tier depends on values nobody has read yet at
	// `tools/list` time, so only these can promise it in a title.
	const alwaysAsks =
		isSwitch ||
		isTagCapability(capability) ||
		isReorderCapability(capability) ||
		isDeleteCapability(capability) ||
		isTextCommitCapability(capability) ||
		projectImageAlwaysAsks(capability) ||
		relatedLinkAlwaysAsks(capability) ||
		peopleAlwaysAsks(capability) ||
		capability === START_IMPORT_TASKS ||
		(isVersionCapability(capability) && capability !== 'add_resume_version');

	const properties: Record<string, unknown> = { profile_id: PROFILE_ID_PROPERTY };
	const required = ['profile_id'];
	const targeting = targetingFor(capability);

	if (targeting) {
		// A job or an application, named by its own id. This branch comes first
		// because `add_activity_record` is an add that still needs one: its
		// argument names the application the entry is filed under, where a profile
		// add needs nothing — the key already says which profile.
		properties[targeting.arg] = { type: 'integer', description: targeting.argDescription };
		required.push(targeting.arg);
	} else if (!isAdd && !def.singleton) {
		// A profile add has no row yet, and a settings row is the profile's own, so
		// neither names one; everything else does. `entry_id` rather
		// than `id`, so a schema that also carries `work_experience.*` fields cannot
		// be read as though the id were one of them.
		properties.entry_id = {
			type: 'integer',
			description: 'Which entry, by the id returned from read_profile_section.'
		};
		required.push('entry_id');
	}

	const translated = new Set<string>();
	for (const [name, kind] of Object.entries(def.fields)) {
		const translation = parseTranslationField(name);
		// Every field the tool does not require takes null, which clears it
		// (`coerceField`), and the schema has to say so. One that allowed only a
		// string left a client nothing to send for "clear this" but the text
		// "null", and that is what got stored as a project's link. A required
		// field cannot be cleared, so it does not offer null.
		if (!translation) {
			properties[name] = jsonType(kind, !def.requiredFields?.includes(name));
		} else if (languages.includes(translation.locale)) {
			properties[name] = translationProperty(translation.base, translation.locale);
			translated.add(translation.locale);
		}
	}

	// Before the rationale, so the required list reads in the order the schema
	// declares: which profile, which row, what to write, and why.
	required.push(...(def.requiredFields ?? []));

	properties.rationale = RATIONALE_PROPERTY;
	required.push('rationale');

	return {
		name: capability,
		description: [
			`${def.title}.`,
			saidOnce ? withoutRepeatedText(def.contract) : def.contract,
			translated.size > 0 && !saidOnce ? translationRule([...translated]) : undefined,
			parents
		]
			.filter(Boolean)
			.join('\n\n'),
		inputSchema: {
			type: 'object',
			properties,
			required,
			// Named fields only. A client that invents one gets an error rather than
			// having it silently dropped, which is the difference between an agent
			// that corrects itself and one that reports success having written
			// nothing.
			additionalProperties: false
		},
		annotations: {
			...annotationsFor(capability),
			// A hide or a show writes nothing but tags, so an agent reading only the
			// schema would see a tool with no fields and no clue what it does. A commit
			// writes one integer, which says even less about what it replaces.
			title: alwaysAsks ? `${def.title} (needs your approval)` : def.title
		}
	};
}

/**
 * One write tool per capability, with the blocks the registry's contracts
 * promise: the parents a parent-owned section may name, where an add reads
 * what it might duplicate, the versions a tag may name, the tag verb an edit
 * points at, and a translation field per language the profile writes in.
 * `toolsFor` builds the server's list from it; the chat builds a turn's from
 * the capabilities live on its page (ai-chat/agent/tools.ts).
 *
 * Without an actor this is the shape and nothing else — every tool, every
 * schema, and contracts that still say "listed below" with nothing under
 * them. That is the right answer for a caller asking what this server
 * offers, and the wrong one to serve to an agent, which is why the route
 * passes the key's profile.
 */
export async function writeToolsFor(
	capabilities: Capability[],
	actor?: ProfileActor,
	{ saidOnce = false }: { saidOnce?: boolean } = {}
): Promise<McpTool[]> {
	const parents = actor ? await parentBlocksFor(actor, capabilities) : null;
	// A translation field is listed only in a language this profile writes in,
	// so a profile that has never translated anything sees the tools it always
	// did. Without an actor there is no profile to ask, and so no languages.
	const languages = actor ? await translatedLocales(actor.profileId) : [];
	// The same list the entry's page offers as chips; see tag-capabilities.ts.
	const versions =
		actor && capabilities.some(isTagCapability) ? await libraryVersions(actor.profileId) : null;
	const extraFor = (c: Capability): string | undefined =>
		[
			parents?.get(c) ?? inventoryHintFor(c),
			versions && isTagCapability(c) ? renderVersions(versions) : undefined,
			tagHintFor(c, capabilities)
		]
			.filter(Boolean)
			.join('\n\n') || undefined;
	return capabilities.map((c) => writeTool(c, extraFor(c), languages, saidOnce));
}
