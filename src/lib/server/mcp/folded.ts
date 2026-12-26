/**
 * One tool per verb for the capabilities that differ only by the kind of thing
 * they act on.
 *
 * `generic.ts` folded the section verbs. Four more families have the same
 * shape: a version written for a text (`add_<kind>_version`, five kinds), a
 * version taken as the text (`use_<kind>_version`, five), a project's pictures
 * (four verbs over two kinds of project) and a link added to an entry (three
 * kinds of entry). 21 tools that said seven things, in 40,000 of the list's
 * 126,000 characters (measured 2026-12-20, a write key on the test profile).
 *
 * The seven tools here take the kind as an argument. Like the section verbs
 * each is a router: the kind names the capability that exists already, whose
 * validation, tier, request and undo run as they did, and whose own name stays
 * callable.
 *
 * ## Derived, not written again
 *
 * A family's members say the same thing with a different noun and a different
 * field prefix, so the folded tool is built from theirs: each member's
 * description is read a paragraph at a time with its noun and field names made
 * general, a paragraph every member shares is said once, and one they do not
 * share (what a letter is, what a story is) is listed per kind. The contracts
 * stay in the registry, where the chat reads them too, and a change to one
 * arrives here without a second copy to keep in step. A test holds that the
 * members still agree where this assumes they do.
 *
 * ## Short names
 *
 * A member's fields carry its kind (`letter_content`,
 * `side_project.screenshot_media_id`), because the chat merges every live
 * capability's fields into one object. A folded tool has the kind in an
 * argument of its own, so its fields are plain: `content`, `media_id`. The
 * router maps them, takes the long names too, and `Routed.say` puts a result
 * that names a field or a per-kind tool back into the words the caller was
 * given.
 *
 * A leaf module, as `generic.ts` is: `tools.ts` hands it the member tools.
 */

import { CAPABILITIES, type Capability } from '#lib/server/ai-chat/capabilities.ts';
import { PROJECT_IMAGE_SECTIONS } from '#lib/server/ai-chat/project-image-capabilities.ts';
import { textVersionFieldName } from '#lib/server/ai-chat/text-commit-capabilities.ts';
import { textFieldNames } from '#lib/server/ai-chat/text-version-capabilities.ts';
import { LINK_SUBJECT_KINDS } from '#lib/server/profile/related-links.ts';
import { PROFILE_RESOURCES } from '#lib/server/profile/resources.ts';
import { TEXT_KINDS, TEXT_KIND_NAMES } from '#lib/server/texts/profile-texts.ts';
import { OTHER_DELETES } from './generic';
import type { ToolAnnotations } from './tiers';
import { UPLOAD_KINDS } from './upload-kinds';

export const FOLDED_TOOL_NAMES = [
	'add_text_version',
	'use_text_version',
	'add_screenshot',
	'remove_screenshot',
	'reorder_screenshots',
	'set_logo',
	'add_related_link'
] as const;

export type FoldedTool = (typeof FOLDED_TOOL_NAMES)[number];

export function isFoldedTool(name: string): name is FoldedTool {
	return (FOLDED_TOOL_NAMES as readonly string[]).includes(name);
}

/** One capability a folded tool stands in for. */
interface Member {
	/** What the selector argument is for this one: a text kind or a section. */
	value: string;
	capability: Capability;
	/** What its contract calls the thing it acts on. */
	noun: string;
	/** The folded tool's field names, and the capability's own for each. */
	fields: Record<string, string>;
}

interface Fold {
	name: FoldedTool;
	selector: 'kind' | 'section';
	/** What the selector's property says. */
	selects: string;
	/** The members' nouns, as one. */
	noun: string;
	/** The id argument the members share, and what it says here. */
	target: { arg: string; description: string };
	/** How the members' contracts write this family's name when they mean any of them. */
	placeholder: string;
	members: Member[];
}

const TEXT_TARGET = {
	arg: 'text_id',
	description:
		'Which text, by the id list_texts returns under that kind. Ids are per kind: ' +
		'letter 12 has nothing to do with story 12.'
};

const TEXT_SELECTS = 'Which kind of text, as list_texts names it.';

function pictureFold(
	name: FoldedTool,
	capability: (section: string) => string,
	placeholder: string,
	short: string,
	field: string
): Fold {
	return {
		name,
		selector: 'section',
		selects: 'Which kind of project the entry is.',
		noun: 'project',
		target: {
			arg: 'entry_id',
			description: 'Which project, by the id read_profile_section returns for that section.'
		},
		placeholder,
		members: PROJECT_IMAGE_SECTIONS.map((section) => ({
			value: section,
			capability: capability(section) as Capability,
			noun: PROFILE_RESOURCES[section].label,
			fields: { [short]: `${section}.${field}` }
		}))
	};
}

const FOLDS: Fold[] = [
	{
		name: 'add_text_version',
		selector: 'kind',
		selects: TEXT_SELECTS,
		noun: 'text',
		target: TEXT_TARGET,
		placeholder: 'add_<kind>_version',
		members: TEXT_KIND_NAMES.map((kind) => ({
			value: kind,
			capability: `add_${kind}_version` as Capability,
			noun: TEXT_KINDS[kind].noun,
			fields: { content: textFieldNames(kind).content, note: textFieldNames(kind).note }
		}))
	},
	{
		name: 'use_text_version',
		selector: 'kind',
		selects: TEXT_SELECTS,
		noun: 'text',
		target: TEXT_TARGET,
		placeholder: 'use_<kind>_version',
		members: TEXT_KIND_NAMES.map((kind) => ({
			value: kind,
			capability: `use_${kind}_version` as Capability,
			noun: TEXT_KINDS[kind].noun,
			fields: { version_id: textVersionFieldName(kind) }
		}))
	},
	pictureFold(
		'add_screenshot',
		(section) => `add_${section}_screenshot`,
		'add_<project>_screenshot',
		'media_id',
		'screenshot_media_id'
	),
	pictureFold(
		'remove_screenshot',
		(section) => `remove_${section}_screenshot`,
		'remove_<project>_screenshot',
		'image_id',
		'screenshot_image_id'
	),
	pictureFold(
		'reorder_screenshots',
		(section) => `reorder_${section}_screenshots`,
		'reorder_<project>_screenshots',
		'order',
		'screenshot_order'
	),
	pictureFold(
		'set_logo',
		(section) => `set_${section}_logo`,
		'set_<project>_logo',
		'media_id',
		'logo_media_id'
	),
	{
		name: 'add_related_link',
		selector: 'section',
		selects: 'Which section the entry is in.',
		noun: 'entry',
		target: {
			arg: 'entry_id',
			description: 'Which entry, by the id read_profile_section returns for that section.'
		},
		placeholder: 'add_<entry>_related_link',
		members: LINK_SUBJECT_KINDS.map((kind) => ({
			value: kind,
			capability: `add_${kind}_related_link` as Capability,
			noun: PROFILE_RESOURCES[kind].label,
			fields: { url: `${kind}.link_url`, note: `${kind}.link_note` }
		}))
	}
];

const FOLD_BY_NAME = new Map(FOLDS.map((fold) => [fold.name as string, fold]));

/** Each folded capability, with the tool that stands in for it and the value that picks it. */
const FOLD_BY_CAPABILITY = new Map(
	FOLDS.flatMap((fold) =>
		fold.members.map((member) => [member.capability as string, { fold, member }] as const)
	)
);

/** The folded tool that stands in for this capability, or null when it keeps a tool of its own. */
export function foldedToolFor(capability: Capability): FoldedTool | null {
	return FOLD_BY_CAPABILITY.get(capability)?.fold.name ?? null;
}

/** The capabilities one folded tool stands in for, among those this server offers. */
export function foldedMembers(tool: FoldedTool, capabilities: readonly Capability[]): Capability[] {
	return membersOf(FOLD_BY_NAME.get(tool) as Fold, capabilities).map((m) => m.capability);
}

function membersOf(fold: Fold, capabilities: readonly Capability[]): Member[] {
	return fold.members.filter((member) => capabilities.includes(member.capability));
}

const escaped = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/**
 * Each name the generic list leaves out, with the tool that stands in for it:
 * the folds here, the deletes `delete_entry` takes beside the sections, and the
 * three upload links.
 */
const STANDS_IN = new Map<string, { tool: string; selector: string; value: string }>([
	...[...FOLD_BY_CAPABILITY].map(
		([name, { fold, member }]) =>
			[name, { tool: fold.name, selector: fold.selector, value: member.value }] as const
	),
	...Object.entries(OTHER_DELETES).map(
		([value, { capability }]) =>
			[capability as string, { tool: 'delete_entry', selector: 'section', value }] as const
	),
	...Object.entries(UPLOAD_KINDS).map(
		([value, name]) =>
			[name as string, { tool: 'request_upload', selector: 'kind', value }] as const
	)
]);

const MEMBER_NAME = new RegExp(
	`\\b(${[...STANDS_IN.keys()]
		// Longest first, so a name that begins another is not taken for it.
		.sort((a, b) => b.length - a.length)
		.map(escaped)
		.join('|')})\\b`,
	'g'
);

/** `tool (kind "a") or tool (kind "b")`: every kind of one tool, which is the tool. */
const EVERY_KIND =
	/\b(\w+) \((?:kind|section) "\w+"\)(?:,?\s+(?:(?:or|and)\s+)?\1 \((?:kind|section) "\w+"\))+/g;

/**
 * Text that names a per-kind tool, naming the folded one.
 *
 * The contracts and the results are the registry's, written when every kind had
 * a tool, and they point at each other: an empty letter says which tool writes
 * its text. In the list this server serves none of those names is a tool, and
 * an agent sent to one finds nothing. The kind the old name carried is kept
 * beside the new one, since "write it with add_text_version" leaves out which
 * of five.
 *
 * `bare` drops that, for a folded tool's own description, where the kinds are
 * listed already.
 */
export function namingFolded(text: string, bare = false): string {
	let out = text.replace(MEMBER_NAME, (name) => {
		const found = STANDS_IN.get(name);
		if (!found) return name;
		return bare ? found.tool : `${found.tool} (${found.selector} "${found.value}")`;
	});
	for (const fold of FOLDS) out = out.replaceAll(fold.placeholder, fold.name);
	return out.replace(EVERY_KIND, '$1');
}

/** A member's text in the folded tool's words: its fields short, its noun the family's. */
function generalised(text: string, fold: Fold, member: Member): string {
	let out = text;
	for (const [short, full] of Object.entries(member.fields)) {
		out = out.replaceAll(`"${full}"`, `"${short}"`);
	}
	out = out.replace(new RegExp(`\\b${escaped(member.noun)}\\b`, 'g'), fold.noun);
	// "a answer" and "an entry": the article follows the noun it now stands before.
	const article = /^[aeiou]/.test(fold.noun) ? 'n' : '';
	out = out.replace(
		new RegExp(`\\b([Aa])n? ${escaped(fold.noun)}\\b`, 'g'),
		`$1${article} ${fold.noun}`
	);
	return namingFolded(out, true);
}

/** The shape of a tool as `tools.ts` lists one; declared here so this stays a leaf. */
interface Tool {
	name: string;
	description: string;
	inputSchema: {
		type: string;
		properties?: Record<string, unknown>;
		required?: string[];
		additionalProperties?: boolean;
	};
	annotations: ToolAnnotations;
}

/**
 * One family's description, from its members'.
 *
 * Paragraph by paragraph: one that every member says alike, once its noun and
 * field names are general, is said once; one they say differently is each
 * member's own, under its kind. Members whose descriptions no longer line up
 * are listed whole, which is long and still right.
 */
function foldedDescription(fold: Fold, members: Member[], tools: Tool[]): string {
	const paragraphs = tools.map((tool) => tool.description.split('\n\n'));
	const aligned = paragraphs.every((list) => list.length === paragraphs[0].length);

	const own = (index: number | null) =>
		members
			.map((member, at) => {
				let text = index === null ? tools[at].description : paragraphs[at][index];
				for (const [short, full] of Object.entries(member.fields)) {
					text = text.replaceAll(`"${full}"`, `"${short}"`);
				}
				return `- "${member.value}": ${namingFolded(text)}`;
			})
			.join('\n');

	if (!aligned) return `By ${fold.selector}:\n${own(null)}`;

	return paragraphs[0]
		.map((_, index) => {
			const said = members.map((member, at) => generalised(paragraphs[at][index], fold, member));
			return said.every((text) => text === said[0])
				? said[0]
				: `What each ${fold.selector} is:\n${own(index)}`;
		})
		.join('\n\n');
}

/**
 * The list with each family's tools replaced by its one, where the first of
 * them stood.
 *
 * Takes the tools as built, so a folded tool's schema and annotations are its
 * members' and not a second description of them.
 */
export function foldTools<T extends Tool>(tools: T[], capabilities: readonly Capability[]): Tool[] {
	const byName = new Map(tools.map((tool) => [tool.name, tool]));
	const out: Tool[] = [];
	const done = new Set<FoldedTool>();

	for (const tool of tools) {
		const found = FOLD_BY_CAPABILITY.get(tool.name);
		if (!found) {
			out.push(tool);
			continue;
		}
		const { fold } = found;
		if (done.has(fold.name)) continue;
		done.add(fold.name);

		const members = membersOf(fold, capabilities).filter((member) => byName.has(member.capability));
		const memberTools = members.map((member) => byName.get(member.capability) as T);
		const [first] = members;
		const [firstTool] = memberTools;
		const properties = firstTool.inputSchema.properties ?? {};
		const short = Object.fromEntries(
			Object.entries(first.fields).map(([name, full]) => [full, name])
		);

		out.push({
			name: fold.name,
			description: foldedDescription(fold, members, memberTools),
			inputSchema: {
				type: 'object',
				properties: {
					profile_id: properties.profile_id,
					[fold.selector]: {
						type: 'string',
						enum: members.map((member) => member.value),
						description: fold.selects
					},
					[fold.target.arg]: { type: 'integer', description: fold.target.description },
					...Object.fromEntries(
						Object.entries(first.fields).map(([name, full]) => [name, properties[full]])
					),
					rationale: properties.rationale
				},
				required: (firstTool.inputSchema.required ?? []).flatMap((name) =>
					name === 'profile_id' ? [name, fold.selector] : [short[name] ?? name]
				),
				additionalProperties: false
			},
			annotations: {
				...firstTool.annotations,
				title: generalised(firstTool.annotations.title ?? '', fold, first)
			}
		});
	}

	return out;
}

type Args = Record<string, unknown>;

/** What a folded call names: the capability, its arguments, and how to word its result. */
export interface Routed {
	capability: Capability;
	args: Args;
	/** A result written in the capability's words, in the folded tool's. */
	say: (text: string) => string;
	/** The capability's field names, and the folded tool's for each. */
	short: Record<string, string>;
}

/** A value some clients send as its JSON text; see `generic.ts`. */
function parsed(value: unknown): unknown {
	if (typeof value !== 'string') return value;
	const text = value.trim();
	if (!text.startsWith('[')) return value;
	try {
		return JSON.parse(text);
	} catch {
		return value;
	}
}

/** "answer" for "question", "cheat sheet" for "cheat_sheet": the kind somebody plainly meant. */
function memberFor(members: Member[], value: string): Member | undefined {
	const wanted = value.trim().toLowerCase();
	return (
		members.find((member) => member.value === wanted) ??
		members.find(
			(member) => member.noun === wanted || member.value === wanted.replaceAll(/[\s-]+/g, '_')
		)
	);
}

/**
 * Which capability a folded call names, and the arguments that capability
 * takes, or the refusal an agent can act on.
 *
 * As `routeGeneric` is: lenient about shape, strict about names. A field under
 * the capability's own long name is taken as the short one; an argument the
 * tool does not have is refused rather than dropped.
 */
export function routeFolded(
	tool: FoldedTool,
	args: Args,
	capabilities: readonly Capability[]
): Routed | { error: string } {
	const fold = FOLD_BY_NAME.get(tool) as Fold;
	const members = membersOf(fold, capabilities);
	const takes = members.map((member) => member.value).join(', ');
	const selected = args[fold.selector];

	if (typeof selected !== 'string' || selected.trim() === '') {
		return { error: `"${fold.selector}" is required. ${tool} takes: ${takes}.` };
	}

	const member = memberFor(members, selected);
	if (!member) {
		return {
			error: `${tool} does not take ${fold.selector} "${selected}". It takes: ${takes}.`
		};
	}

	const def = CAPABILITIES[member.capability];
	const out: Args = { profile_id: args.profile_id, rationale: args.rationale };
	if (fold.target.arg in args) out[fold.target.arg] = args[fold.target.arg];

	const own = new Set(['profile_id', 'rationale', fold.selector, fold.target.arg]);
	const names = Object.keys(member.fields);
	const unknown: string[] = [];

	for (const [name, value] of Object.entries(args)) {
		if (own.has(name)) continue;
		const full = member.fields[name] ?? (name in def.fields ? name : null);
		if (!full) unknown.push(name);
		// Only a list is read back from its JSON text: a letter may well begin
		// with a bracket.
		else out[full] = def.fields[full].endsWith('Array') ? parsed(value) : value;
	}

	const quoted = (list: string[]) => list.map((name) => `"${name}"`).join(', ');

	if (unknown.length > 0) {
		return {
			error:
				`${tool} has no argument ${quoted(unknown)}. Beside "${fold.selector}" and ` +
				`"${fold.target.arg}" it takes ${quoted(names)}. Nothing was written.`
		};
	}

	const missing = names.filter(
		(name) => def.requiredFields?.includes(member.fields[name]) && !(member.fields[name] in out)
	);
	if (missing.length > 0 || !names.some((name) => member.fields[name] in out)) {
		return {
			error: `${quoted(missing.length > 0 ? missing : names)} is required. Nothing was written.`
		};
	}

	const short = Object.fromEntries(
		Object.entries(member.fields).map(([name, full]) => [full, name])
	);
	return {
		capability: member.capability,
		args: out,
		short,
		say: (text) => {
			let said = text;
			for (const [full, name] of Object.entries(short)) said = said.replaceAll(full, name);
			return namingFolded(said);
		}
	};
}
