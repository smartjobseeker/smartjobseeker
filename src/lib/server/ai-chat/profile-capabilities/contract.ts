/**
 * What the model is told a section takes.
 */
import {
	assistantFields,
	HIDEABLE_RESOURCES,
	PROFILE_RESOURCES,
	type FieldSpec,
	type ProfileResource,
	type ProfileResourceName
} from '#lib/server/profile/resources.ts';
import {
	CANNOT_CHANGE_TAIL,
	FIELDS_REPLACED_OUTRIGHT,
	NO_INVENTED_HISTORY
} from '../contract-rules';
import { wireName } from './names';
import { childSectionsOf } from './rows';

/** One line of the contract's field list. */
function describeField(name: string, spec: FieldSpec): string {
	const parts: string[] = [];
	if (spec.note) parts.push(spec.note);
	if (spec.allowed) parts.push(`one of: ${spec.allowed.join(', ')}`);
	if (spec.kind === 'date') parts.push('YYYY-MM-DD');
	if (spec.kind === 'int') parts.push('a whole number, no separators');

	return parts.length > 0 ? `- "${name}" — ${parts.join('. ')}.` : `- "${name}"`;
}

/**
 * The prose contract for a section.
 *
 * Prose and not just a schema, for the reason recorded on `CapabilityDef`:
 * passing a schema is not enough with either provider, and spelling the contract
 * out in words is what makes structured output hold. What is generated here is
 * the part that varies — which fields exist and what each holds. Rules that are
 * true of every capability live once in `renderCapabilityPrompt`'s preamble.
 */
export function contractFor(resource: ProfileResource, name: ProfileResourceName): string {
	const fields = assistantFields(resource);
	const lines = Object.entries(fields).map(([column, spec]) =>
		describeField(wireName(name, column), spec)
	);

	const withheld = Object.entries(resource.fields).filter(([, spec]) => spec.notForAssistant);

	return `You may propose corrections to this ${resource.label}.

Every field name here begins with "${name}." — that prefix says which part of the
profile the field belongs to, and several parts have a field with the same short
name. Use the full name exactly as written:

${lines.join('\n')}

${FIELDS_REPLACED_OUTRIGHT}${
		withheld.length > 0
			? `

You cannot change ${withheld.map(([column]) => `"${column}"`).join(' or ')} here.${CANNOT_CHANGE_TAIL}`
			: ''
	}

${NO_INVENTED_HISTORY}`;
}

/**
 * What a section's add and edit write, for a surface that describes the fields
 * away from the contract: the MCP server's generic verbs take any section, so
 * `read_profile_section` says this instead of a tool per section
 * (mcp/section-guide.ts). The lines are the contract's own, so the two cannot
 * describe a field differently.
 */
export function sectionWriteGuide(name: ProfileResourceName): {
	fields: { name: string; line: string; required: boolean }[];
	/** Columns neither verb writes, by their short names. */
	withheld: string[];
	/** The add-only field that writes a new entry hidden, where there is one. */
	hidden: string | null;
	startsOffDocuments: boolean;
	/** Whether a show leaves something inside the entry hidden. */
	hideableChildren: boolean;
} {
	const resource = PROFILE_RESOURCES[name];
	return {
		fields: Object.entries(assistantFields(resource)).map(([column, spec]) => ({
			name: wireName(name, column),
			line: describeField(wireName(name, column), spec),
			required: resource.required.includes(column)
		})),
		withheld: Object.entries(resource.fields)
			.filter(([, spec]) => spec.notForAssistant)
			.map(([column]) => column),
		hidden: hiddenField(name),
		startsOffDocuments: !!resource.startsOffDocuments,
		hideableChildren: childSectionsOf(name).some((child) =>
			(HIDEABLE_RESOURCES as readonly string[]).includes(child)
		)
	};
}

/**
 * The wire name of an add's "keep it off the documents" switch, or null where
 * the section cannot hide anything.
 *
 * On the add verb only. Taking an EXISTING entry off the documents is a hide,
 * and a hide is a request the applicant approves (see `tiers.ts`), because it
 * removes something they chose to show. An entry that is hidden from the moment
 * it exists removes nothing, and without this the only way to add one was to
 * add it visible and then ask to hide it: every document showed it in between,
 * and each entry cost an approval that protected nothing. Not a column, so
 * `toColumns` drops it and `apply` reads it separately.
 */
export function hiddenField(name: ProfileResourceName): string | null {
	// Nothing to ask for where every new entry starts off the documents.
	if (PROFILE_RESOURCES[name].startsOffDocuments) return null;
	return (HIDEABLE_RESOURCES as readonly string[]).includes(name) ? wireName(name, 'hidden') : null;
}
