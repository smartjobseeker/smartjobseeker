/**
 * One tool per verb for the profile's sections, in place of one per section
 * and verb.
 *
 * The registry has a capability for each section and verb (`edit_skill`,
 * `hide_education`, ...), and this server listed a tool for each: 91 of its
 * 152 tools and 142,000 of the list's 255,000 characters (measured 2026-12-20,
 * a write key on the test profile). A client that loads every definition up
 * front paid that in every conversation, and several clients refuse a server
 * with more tools than a few dozen.
 *
 * The seven tools here take the section as an argument. Each is a router and
 * nothing more: `(verb, section)` names the capability that exists already, and
 * from there validation, tiers, requests, undo and the history run as they did.
 * The per-section names stay callable, unlisted, so a conversation begun before
 * the change and a note that names a tool keep working.
 *
 * What the schema loses is the field list, since `fields` is an object this
 * tool cannot spell out for sixteen sections. `read_profile_section` says it
 * instead (section-guide.ts), where an agent has to look before it writes
 * anyway. And because no schema stands between a wrong field name and the
 * write any more, the router refuses one itself, naming the fields the section
 * has: before this, a field the client's schema check let through was dropped
 * without a word.
 *
 * A leaf module: `tools.ts` builds its list from here, so nothing here imports
 * it back.
 */

import { CAPABILITIES, type Capability } from '#lib/server/ai-chat/capabilities.ts';
import {
	isHideable,
	PROFILE_RESOURCE_NAMES,
	PROFILE_RESOURCES,
	type ProfileResourceName
} from '#lib/server/profile/resources.ts';
import { PROFILE_ROW } from '#lib/server/profile/basic-info.ts';
import { parseTranslationField } from '#lib/server/profile/section-translations.ts';
import {
	DELETE_ONLY_WHEN_ASKED,
	FIELDS_REPLACED_OUTRIGHT,
	REORDER_ONLY_WHEN_ASKED,
	TAG_MEANINGS
} from '#lib/server/ai-chat/contract-rules.ts';
import type { ToolAnnotations } from './tiers';

/** The generic tools, and the verb each stands in for. */
export const GENERIC_VERBS = {
	add_entry: 'add',
	edit_entry: 'edit',
	hide_entry: 'hide',
	show_entry: 'show',
	tag_entry: 'tag',
	reorder_section: 'reorder',
	delete_entry: 'delete'
} as const;

export type GenericTool = keyof typeof GENERIC_VERBS;

export const GENERIC_TOOL_NAMES = Object.keys(GENERIC_VERBS) as GenericTool[];

export function isGenericTool(name: string): name is GenericTool {
	return name in GENERIC_VERBS;
}

/** Something `delete_entry` deletes that is not an entry in a section. */
interface OtherDelete {
	capability: Capability;
	/** The capability's own id argument, which `entry_id` stands for here. */
	arg: string;
	/** The tool's field names, and the capability's own for each. */
	fields: Record<string, string>;
}

/**
 * The deletes of things that are not sections, taken by `delete_entry` as well.
 *
 * Each is what a section's delete is: always a request, an id and next to
 * nothing else. A tool each took three places in a list that is held to sixty
 * (`planning/IMPORT-TASKS-MCP.md`). Their own names stay callable.
 */
export const OTHER_DELETES: Record<string, OtherDelete> = {
	person: { capability: 'delete_person', arg: 'person_id', fields: {} },
	related_link: { capability: 'delete_related_link', arg: 'link_id', fields: {} },
	resume_version: {
		capability: 'delete_resume_version',
		arg: 'version_id',
		fields: { move_to: 'resume_version.move_to' }
	}
};

/** The kinds beside the sections that one generic tool takes. */
function otherKinds(tool: GenericTool, capabilities: readonly Capability[]): string[] {
	if (tool !== 'delete_entry') return [];
	return Object.keys(OTHER_DELETES).filter((kind) =>
		capabilities.includes(OTHER_DELETES[kind].capability)
	);
}

/**
 * The section a generated capability acts on, or null for one that acts on a
 * job, an application or anything else that is not a section.
 *
 * Null rather than a cast: `edit_job_details` slices to "job_details", which is
 * not a section and never was — the cast simply said it was, and every caller
 * that compared it to a real section name happened to get the right answer for
 * the wrong reason.
 */
export function sectionFor(capability: Capability): ProfileResourceName | null {
	const section = capability.slice(capability.indexOf('_') + 1);
	return section in PROFILE_RESOURCES ? (section as ProfileResourceName) : null;
}

/** The generic tool that stands in for this capability, or null when it keeps a tool of its own. */
export function genericToolFor(capability: Capability): GenericTool | null {
	if (Object.values(OTHER_DELETES).some((other) => other.capability === capability)) {
		return 'delete_entry';
	}
	if (!sectionFor(capability)) return null;
	const verb = capability.slice(0, capability.indexOf('_'));
	return GENERIC_TOOL_NAMES.find((tool) => GENERIC_VERBS[tool] === verb) ?? null;
}

/** The sections one generic tool takes, in the profile's own order. */
export function genericSections(
	tool: GenericTool,
	capabilities: readonly Capability[]
): ProfileResourceName[] {
	const verb = GENERIC_VERBS[tool];
	return PROFILE_RESOURCE_NAMES.filter((section) =>
		(capabilities as readonly string[]).includes(`${verb}_${section}`)
	);
}

/** The generic tools that take this section, for a read that says how it is changed. */
export function genericToolsForSection(
	section: ProfileResourceName,
	capabilities: readonly Capability[]
): GenericTool[] {
	return GENERIC_TOOL_NAMES.filter((tool) => genericSections(tool, capabilities).includes(section));
}

const ENTRY_ID = {
	type: 'integer',
	description: 'Which entry, by the id returned from read_profile_section.'
};

/**
 * The seven tools, for the capabilities this server offers.
 *
 * `shared` is the two properties every change tool carries, passed in so they
 * stay one object with the per-capability tools'. `versions` is the tag verb's
 * list of the names a tag may take, as the per-section tag tools carried it.
 *
 * Each carries the rule its verb is held to (ai-chat/contract-rules.ts). With a
 * tool per section those were taken off the tools and said once in the
 * server's instructions, to save saying each thirty times. One tool per verb
 * says each once anyway, and says it where it is read: a client in daily use
 * shows a model only the first 4,096 characters of a server's instructions,
 * which is how an agent came to tell an applicant that a tag can only name a
 * version.
 */
export function genericTools(
	capabilities: readonly Capability[],
	shared: { profileId: Record<string, unknown>; rationale: Record<string, unknown> },
	versions?: string
): {
	name: GenericTool;
	description: string;
	inputSchema: {
		type: string;
		properties: Record<string, unknown>;
		required: string[];
		additionalProperties: boolean;
	};
	annotations: ToolAnnotations;
}[] {
	const tool = (
		name: GenericTool,
		title: string,
		description: string,
		own: Record<string, unknown>,
		required: string[]
	) => {
		const isAdd = name === 'add_entry';
		const asks = name !== 'add_entry' && name !== 'edit_entry';
		return {
			name,
			description,
			inputSchema: {
				type: 'object',
				properties: {
					profile_id: shared.profileId,
					section: {
						type: 'string',
						enum: [...genericSections(name, capabilities), ...otherKinds(name, capabilities)],
						description:
							name === 'delete_entry'
								? 'Which section, as list_profile_sections names it, or one of the other kinds above.'
								: 'Which section, as list_profile_sections names it.'
					},
					...own,
					rationale: shared.rationale
				},
				required: ['profile_id', 'section', ...required, 'rationale'],
				additionalProperties: false
			},
			annotations: {
				title: asks ? `${title} (needs your approval)` : title,
				readOnlyHint: false,
				// As `annotationsFor` grades the capabilities behind them: an add
				// destroys nothing and repeats as a duplicate, everything else
				// overwrites something and repeats as the same write.
				destructiveHint: !isAdd,
				idempotentHint: !isAdd,
				openWorldHint: false
			}
		};
	};

	return [
		tool(
			'add_entry',
			'Add an entry to a section',
			`Add an entry to one section of the profile: a role, a skill, an achievement ` +
				`under a role, and so on.\n\n` +
				`Call read_profile_section for the section first. It returns the field ` +
				`names "fields" takes, which of them a new entry must have, the entries a ` +
				`parent field may name, and what the section already holds. Something ` +
				`already there is corrected with edit_entry, not added a second time: a ` +
				`second copy is a duplicate on every document, and they have to find and ` +
				`remove it.`,
			{
				fields: {
					type: 'object',
					description:
						'The new entry: an object keyed by the field names read_profile_section ' +
						'gives for the section, such as {"skill.name": "TypeScript"}.'
				}
			},
			['fields']
		),
		tool(
			'edit_entry',
			'Correct an entry',
			`Correct one entry in a section of the profile.\n\n` +
				`"fields" is a patch: only the fields you change, by the names ` +
				`read_profile_section returns on the entry. Read the entry first.\n\n` +
				`${FIELDS_REPLACED_OUTRIGHT}\n\n` +
				`Where an entry prints is not a field: that is tag_entry, hide_entry and ` +
				`show_entry. When they ask for a field read_profile_section says cannot be ` +
				`written, say so plainly and tell them where in the profile to do it ` +
				`themselves. Do not work around it by writing the value into another field.`,
			{
				entry_id: ENTRY_ID,
				fields: {
					type: 'object',
					description:
						'The fields to change: an object keyed by the field names on the entry, ' +
						'such as {"skill.level": "expert"}. null clears a field.'
				}
			},
			['entry_id', 'fields']
		),
		tool(
			'hide_entry',
			'Hide an entry',
			`Take one entry off every CV and every export.\n\n` +
				`It is not deleted: they can put it back from the section's page, and it ` +
				`still counts for job matching. It prints nowhere until they do, so ask ` +
				`only when they have asked for it, not because it looks weak to you. An ` +
				`entry they are not proud of is still theirs to decide about.\n\n` +
				`read_profile_section says which entries are hidden already, and what ` +
				`else a hide takes off in that section.`,
			{ entry_id: ENTRY_ID },
			['entry_id']
		),
		tool(
			'show_entry',
			'Show a hidden entry again',
			`Put a hidden entry back on every CV and every export, undoing a hide.\n\n` +
				`Only an entry that is hidden now can be shown; read_profile_section marks ` +
				`them. Somebody chose to hide it, so ask only when they have asked for it, ` +
				`not because it looks useful to you.`,
			{ entry_id: ENTRY_ID },
			['entry_id']
		),
		tool(
			'tag_entry',
			'Change where an entry prints',
			[
				`Change where one entry prints: the tags its page sets under "Resume / CV ` +
					`Versions".\n\n` +
					`"tags" is the complete new list. A tag you leave out is removed, so read ` +
					`the entry's current "tags" with read_profile_section first and change ` +
					`only what was asked. An empty list prints it everywhere.`,
				TAG_MEANINGS,
				versions
			]
				.filter(Boolean)
				.join('\n\n'),
			{
				entry_id: ENTRY_ID,
				tags: { type: 'array', items: { type: 'string' }, description: 'Every tag it keeps.' }
			},
			['entry_id', 'tags']
		),
		tool(
			'reorder_section',
			'Reorder a section',
			`Put one section's entries in a new order. Their documents and their profile ` +
				`list them in this order, so it decides what a reader sees first.\n\n` +
				`"order" is the new order, as entry ids. read_profile_section lists them in ` +
				`their current order and says which entries one reorder of that section ` +
				`has to list.\n\n` +
				REORDER_ONLY_WHEN_ASKED,
			{
				order: {
					type: 'array',
					items: { type: 'integer' },
					description: 'Entry ids, first to last.'
				}
			},
			['order']
		),
		tool(
			'delete_entry',
			'Delete an entry',
			`Ask to delete one entry, for good.\n\n` +
				`It goes with what is filed under it, which read_profile_section names for ` +
				`the section, and it cannot be undone. If they want it off their CVs, that ` +
				`is hide_entry, which can be undone. A section hide_entry does not take ` +
				`has only this.\n\n` +
				`"section" also takes three things that are not sections:\n` +
				`- "person": someone on their applications, by the id read_application ` +
				`lists. Their details go, and their place on every application. To take ` +
				`them off one application only, the applicant does that on its People ` +
				`card. They approve it once, and can undo it.\n` +
				`- "related_link": a link on an entry, by the "link_id" ` +
				`read_profile_section returns. They approve it once, and can undo it.\n` +
				`- "resume_version": by the id list_resume_versions returns, which also ` +
				`says how many entries are tagged for that version alone. Those go to the ` +
				`version named in "move_to", or stay off every document when none is ` +
				`named. Tagging them onto other versions first (tag_entry) is gentler ` +
				`when they belong on more than one.\n\n` +
				DELETE_ONLY_WHEN_ASKED,
			{
				entry_id: {
					type: 'integer',
					description: 'Which one, by the id the read named above returns.'
				},
				move_to: {
					type: 'string',
					description: 'For a "resume_version" only: the slug of the version its own entries go to.'
				}
			},
			['entry_id']
		)
	].filter(
		(entry) =>
			genericSections(entry.name, capabilities).length +
				otherKinds(entry.name, capabilities).length >
			0
	);
}

type Args = Record<string, unknown>;

/** The arguments that are the tool's own, and so never a field name sent beside "fields". */
const OWN_ARGUMENTS = new Set([
	'profile_id',
	'section',
	'entry_id',
	'fields',
	'tags',
	'order',
	'rationale'
]);

/**
 * A value some clients send as its JSON text: an object or an array argument
 * serialised to a string on the way. Read back, so the call is judged by what
 * it says.
 */
function parsed(value: unknown): unknown {
	if (typeof value !== 'string') return value;
	const text = value.trim();
	if (!text.startsWith('{') && !text.startsWith('[')) return value;
	try {
		return JSON.parse(text);
	} catch {
		return value;
	}
}

function isRecord(value: unknown): value is Record<string, unknown> {
	return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/** The call `delete_entry` makes for a kind that is not a section. */
function routeOtherDelete(
	kind: string,
	args: Args
): { capability: Capability; args: Args; short: Record<string, string> } | { error: string } {
	const { capability, arg, fields } = OTHER_DELETES[kind];
	const out: Args = { profile_id: args.profile_id, rationale: args.rationale };

	// The id under the name the read gives it, too: "link_id" is what
	// read_profile_section calls the thing this asks for as "entry_id".
	const id = args.entry_id ?? args[arg];
	if (id !== undefined) out[arg] = id;

	if (given(args.move_to) && !('move_to' in fields)) {
		return { error: `"move_to" is for a "resume_version" only. No request was made.` };
	}
	for (const [name, full] of Object.entries(fields)) {
		const value = args[name] ?? args[full];
		if (given(value)) out[full] = value;
	}

	return {
		capability,
		args: out,
		short: {
			[arg]: 'entry_id',
			...Object.fromEntries(Object.entries(fields).map(([name, full]) => [full, name]))
		}
	};
}

/** Some clients fill in every optional argument, with null or an empty text. */
const given = (value: unknown) =>
	value !== undefined && value !== null && !(typeof value === 'string' && value.trim() === '');

const quoted = (names: string[]) => names.map((name) => `"${name}"`).join(', ');

/**
 * Which capability a generic call names, and the arguments that capability
 * takes, or the refusal an agent can act on.
 *
 * Lenient about shape and strict about names. A short field name ("level" for
 * "skill.level") and a field sent beside "fields" rather than in it are both
 * read as what they plainly mean, since refusing them teaches nothing. A name
 * the section does not have is refused whole: writing the fields that were
 * recognised and dropping the rest reports success for half a change.
 *
 * `short` is there when the capability knows an argument by another name than
 * the one this tool gave it, so a result can be put back into the caller's.
 */
export function routeGeneric(
	tool: GenericTool,
	args: Args,
	capabilities: readonly Capability[]
): { capability: Capability; args: Args; short?: Record<string, string> } | { error: string } {
	const verb = GENERIC_VERBS[tool];
	const others = otherKinds(tool, capabilities);
	const sections = [...genericSections(tool, capabilities), ...others];
	const section = args.section;

	if (typeof section === 'string' && others.includes(section)) {
		return routeOtherDelete(section, args);
	}

	if (typeof section !== 'string' || section.trim() === '') {
		return { error: `"section" is required. ${tool} takes: ${sections.join(', ')}.` };
	}

	if (!(sections as string[]).includes(section)) {
		if (section === PROFILE_ROW) {
			return {
				error:
					`"${PROFILE_ROW}" is the profile's own texts, one entry with no id: ` +
					`edit_profile changes them, and nothing adds, hides, orders or deletes them.`
			};
		}
		if (!(section in PROFILE_RESOURCES)) {
			return { error: `Unknown section "${section}". ${tool} takes: ${sections.join(', ')}.` };
		}
		if (
			(verb === 'hide' || verb === 'show' || verb === 'tag') &&
			!isHideable(section as ProfileResourceName)
		) {
			return {
				error:
					`Nothing filters ${section} on a document, so every entry in it prints and ` +
					`none can be hidden, shown or tagged, by you or from the profile page. ` +
					`No request was made.`
			};
		}
		return { error: `${tool} does not take "${section}". It takes: ${sections.join(', ')}.` };
	}

	if (verb === 'delete' && given(args.move_to)) {
		return { error: `"move_to" is for a "resume_version" only. No request was made.` };
	}

	const capability = `${verb}_${section}` as Capability;
	const def = CAPABILITIES[capability];
	const out: Args = { profile_id: args.profile_id, rationale: args.rationale };
	if ('entry_id' in args) out.entry_id = args.entry_id;

	// One value under one name: the tag verb's list and the reorder's order.
	if (verb === 'tag' || verb === 'reorder') {
		const [field] = Object.keys(def.fields);
		const short = verb === 'tag' ? 'tags' : 'order';
		const value = parsed(args[short] ?? args[field]);
		if (!Array.isArray(value)) {
			return {
				error:
					verb === 'tag'
						? `"tags" is required: the complete new list, and [] to print it everywhere.`
						: `"order" is required: the entry ids, in the new order.`
			};
		}
		return { capability, args: { ...out, [field]: value } };
	}

	if (verb !== 'add' && verb !== 'edit') return { capability, args: out };

	const sent = parsed(args.fields);
	const beside = Object.fromEntries(
		Object.entries(args).filter(([name]) => !OWN_ARGUMENTS.has(name))
	);
	const fields = { ...beside, ...(isRecord(sent) ? sent : {}) };
	const known = Object.keys(def.fields);
	const written = known.filter((name) => !parseTranslationField(name));

	if (Object.keys(fields).length === 0) {
		return {
			error:
				`"fields" is required: an object keyed by ${section}'s field names, which ` +
				`read_profile_section returns. ${tool} writes: ${written.join(', ')}.`
		};
	}

	const unknown: string[] = [];
	for (const [name, value] of Object.entries(fields)) {
		const full = known.includes(name) ? name : `${section}.${name}`;
		if (known.includes(full)) out[full] = value;
		else unknown.push(name);
	}

	if (unknown.length > 0) {
		const short = unknown.map((name) => name.replace(`${section}.`, ''));
		const hints = [
			short.includes('tags') && (capabilities as readonly string[]).includes(`tag_${section}`)
				? ` "tags" is tag_entry's.`
				: '',
			verb === 'edit' &&
			short.includes('hidden') &&
			(capabilities as readonly string[]).includes(`hide_${section}`)
				? ` Hiding an entry that exists is hide_entry, and show_entry undoes it.`
				: ''
		].join('');
		return {
			error:
				`${section} has no field ${quoted(unknown)}. ${tool} writes: ` +
				`${written.join(', ')}` +
				(written.length < known.length
					? `, and the translations read_profile_section lists beside them`
					: '') +
				`.${hints} Nothing was written.`
		};
	}

	return { capability, args: out };
}
