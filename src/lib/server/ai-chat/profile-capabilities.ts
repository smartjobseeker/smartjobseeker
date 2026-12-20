/**
 * The assistant's profile capabilities, generated from `PROFILE_RESOURCES`.
 *
 * Jobs and applications are hand-written in `capabilities.ts` because their
 * semantics are bespoke — who may edit a shared job, the summariser side
 * effects, two long texts that are one editing job. Profile sections are not:
 * they are uniform CRUD over profile-owned rows, which is exactly why their
 * nine `+page.server.ts` files read like copies of each other before the write
 * layer replaced them. Generating these is the same argument one level up, and
 * it is what stops a capability becoming a *fourth* convention beside the
 * declaration, the write layer and the form actions.
 *
 * Two things the generator does that a hand-written capability would have to
 * remember:
 *
 * **Namespaced field names.** The proposal schema puts every live capability's
 * field names into one flat enum, so the model sees `summary` once no matter how
 * many sections offer one — and `summary` exists on the profile, on every work
 * experience and on every side project. The wire name is
 * `work_experience.summary`, resolved back to the column only at the point of
 * writing. That does not tell the model which row it meant, which is a separate
 * problem this does not solve; it does mean a field naming the wrong section is
 * a name that fails rather than a value that lands somewhere plausible.
 *
 * **Fields the model may not touch.** `notForAssistant` is not the same question
 * as whether a person may edit a column. It marks the ones whose wrong value is
 * *silent*: a version slug matching no version drops the item from every
 * document without erroring, and a Font Awesome name that does not exist renders
 * a gap. A person editing those sees the result immediately; a proposal card
 * shows the string and looks fine.
 *
 * **The parent, named rather than numbered.** A skill belongs to a category, so
 * its capabilities carry one extra field — `skill.category` — holding the
 * group's NAME. The write layer resolves it against the actor's own categories,
 * which is where the ownership check on the parent lives; what this file adds is
 * that the groups are listed in the prompt and checked against that list before
 * a proposal is stored. A name that matches nothing is then a refusal that says
 * which groups exist, at the point the model can still do something about it,
 * rather than an exception thrown at apply time.
 *
 * **A translation beside each column that has one.** `reference.text.nl` sits
 * next to `reference.text`, so the English and the Dutch it prints as on the
 * Dutch CV are one proposal and one card, and neither can go stale behind the
 * other's back. Which languages a model is offered is the profile's own answer;
 * see `section-translations.ts`.
 */

import {
	assistantFields,
	HIDEABLE_RESOURCES,
	PROFILE_RESOURCE_NAMES,
	PROFILE_RESOURCES,
	type FieldSpec,
	type HideableResourceName,
	type ProfileResource,
	type ProfileResourceName,
	type SectionRow
} from '#lib/server/profile/resources.ts';
import {
	createRow,
	deleteRow,
	matchParentName,
	parentNameRefusal,
	readOwnedRow,
	readOwnedRows,
	setRowTags,
	setRowVisible,
	updateRow,
	validatePatch
} from '#lib/server/profile/write.ts';
import {
	languagesOf,
	LANGUAGES_KEY,
	parseTranslationField,
	readTranslations,
	translatableColumns,
	translatedLocales,
	translatedSince,
	translationField,
	translationFieldKinds,
	translationRefusal,
	translationsIn,
	writeTranslations
} from '#lib/server/profile/section-translations.ts';
import { localeLabel } from '#lib/resume-translations.ts';
import { isHiddenFromDocuments } from '#lib/profile-visibility.ts';
import type {
	CapabilityActor,
	CapabilityDef,
	CapabilityTarget,
	ProposedChange
} from './capabilities';
import type { ContextEntity } from './generation-context';
import {
	CANNOT_CHANGE_TAIL,
	CHECK_BEFORE_ADDING,
	FIELDS_REPLACED_OUTRIGHT,
	NO_INVENTED_HISTORY
} from './contract-rules';

/**
 * The four verbs, and why deletion is not one of them.
 *
 * `edit` and `add` are ordinary. Removal is not: nothing a capability writes is
 * recoverable from the before-image, and a work experience owns achievements,
 * technologies and projects across four tables that a delete takes with it. So
 * the assistant proposes `hide` — the `!resume` + `!cv` tag pair, which takes
 * an entry off every document while leaving the row and its children alone. It
 * is one click to accept and one to undo, on the same page the applicant would
 * have edited it from. In the chat, hard delete stays on the editors' own
 * buttons. An agent over MCP may ask for one (`delete-capabilities.ts`), and
 * that request is built so it is not one click to accept.
 *
 * Undoing an add is the one exception, and it is not that rule loosened. The
 * row it removes is one the registry made itself, whose whole content is in the
 * log, that the applicant has not touched since and that nothing else hangs
 * off — see `addCapability`'s `revert` for how each of those is checked and
 * what happens when one fails. None of these four verbs deletes anything of
 * theirs; an agent can only unwind its own add.
 *
 * `hide` was originally `status: 'draft'`, on the belief that documents render
 * only `published` rows. They do not; nothing filters on that column at all.
 * See HIDEABLE_RESOURCES, which also records why only four of the seven
 * sections have this verb.
 *
 * `show` is hide run backwards, and it was UI-only for no recorded reason: the
 * write, its history entry and its undo all existed, and only a person could
 * reach them. An agent that tidied a skill list could hide half of it and had
 * to hand the other half back as clicks. It asks for approval exactly as a hide
 * does (see `tiers.ts`), because a hidden entry is a choice somebody made.
 */
export type ProfileCapability =
	| `edit_${ProfileResourceName}`
	| `add_${ProfileResourceName}`
	| `hide_${HideableResourceName}`
	| `show_${HideableResourceName}`;

export const PROFILE_VERBS = ['edit', 'add', 'hide', 'show'] as const;

/**
 * Every verb this section actually has.
 *
 * `hide` and `show` are not universal: three of the seven sections are rendered
 * on documents with no filter between them and the page, so there is nothing to
 * write that would take an entry off one, or put it back. See
 * HIDEABLE_RESOURCES. Offering the verb anyway is how the first version of this
 * shipped a write that changed nothing while the assistant reported the entry
 * hidden.
 */
export function verbsFor(resource: ProfileResourceName): ProfileCapability[] {
	const verbs: ProfileCapability[] = [
		`edit_${resource}` as ProfileCapability,
		`add_${resource}` as ProfileCapability
	];
	if ((HIDEABLE_RESOURCES as readonly string[]).includes(resource)) {
		const name = resource as HideableResourceName;
		verbs.push(`hide_${name}`, `show_${name}`);
	}
	return verbs;
}

export const PROFILE_CAPABILITY_NAMES = PROFILE_RESOURCE_NAMES.flatMap(verbsFor);

/** The section a generated capability acts on. */
export function resourceForCapability(capability: ProfileCapability): ProfileResourceName {
	return capability.slice(capability.indexOf('_') + 1) as ProfileResourceName;
}

/**
 * The wire name for a column: the section, then the column.
 *
 * A dot rather than an underscore so the boundary survives a column name that
 * already has underscores in it — `work_experience_start_date` is ambiguous
 * about where the section ends, and every date column here would hit that.
 */
function wireName(resource: ProfileResourceName, column: string): string {
	return `${resource}.${column}`;
}

/** The column a wire name refers to, or null when it names another section's. */
function columnName(resource: ProfileResourceName, field: string): string | null {
	const prefix = `${resource}.`;
	return field.startsWith(prefix) ? field.slice(prefix.length) : null;
}

/**
 * The columns a recorded before-image refers to, accepting either spelling.
 *
 * Not a relaxation of the rule above — that one is for model output, where a
 * field naming another section has to fail rather than land somewhere
 * plausible. This is for `previous` off a history row, and there are two
 * writers of those: a capability records what was proposed, so its keys are
 * namespaced, and `write.ts` records the columns it wrote. Both are the same
 * change and both undo through here.
 *
 * The strict version applied to a column-named before-image resolves every key
 * to null, filters the patch to empty, and `updateRow` reports success at having
 * written nothing — so the history marked the change undone and the value
 * stayed. That is the shape of failure this whole layer exists to remove, and it
 * is why this is a separate function rather than a flag: the two callers want
 * genuinely different answers to a name with no prefix.
 */
function toColumnsFromRecord(
	resource: ProfileResourceName,
	allowed: Record<string, FieldSpec>,
	fields: Record<string, unknown>
): Record<string, unknown> {
	const prefix = `${resource}.`;
	return Object.fromEntries(
		Object.entries(fields)
			.map(
				([field, value]) =>
					[field.startsWith(prefix) ? field.slice(prefix.length) : field, value] as const
			)
			.filter(([column]) => column in allowed)
	);
}

/**
 * Turn a namespaced patch back into column names, keeping only this section's
 * columns and only the ones the assistant may write.
 *
 * The allow-list is repeated here rather than trusted from upstream on purpose.
 * `pickCapabilityFields` already drops anything outside `fields` before
 * `executeCapability` calls `apply`, so in the real flow this is the second
 * check — but `apply` is what actually writes, and a write path that is only
 * safe because of what its caller did is one refactor away from not being. The
 * columns this drops are the ones whose wrong value is silent.
 */
function toColumns(
	resource: ProfileResourceName,
	allowed: Record<string, FieldSpec>,
	fields: Record<string, unknown>
): Record<string, unknown> {
	return Object.fromEntries(
		Object.entries(fields)
			.map(([field, value]) => [columnName(resource, field), value] as const)
			.filter(
				(entry): entry is readonly [string, unknown] => entry[0] !== null && entry[0] in allowed
			)
	);
}

/** The wire name of the field naming this section's parent, or null. */
function parentWireField(resource: ProfileResource, name: ProfileResourceName): string | null {
	return resource.owner.via === 'parent' ? wireName(name, resource.owner.nameField) : null;
}

/**
 * The parent rows this section can be filed under, as names.
 *
 * Carried in `current` beside the values, which is what lets `validate` — which
 * is synchronous and has no database — refuse a group that does not exist. It
 * is read fresh on every turn and again inside `executeCapability`, so the list
 * a proposal is checked against is never the one it was written against.
 */
async function parentLabels(
	resource: ProfileResource,
	actor: CapabilityActor,
	entity?: ContextEntity | null
): Promise<string[] | undefined> {
	if (resource.owner.via !== 'parent') return undefined;
	const parent = PROFILE_RESOURCES[resource.owner.parent];
	// Narrowed to the row the page is about, like the target list is. A page
	// about one role offering "file it under any of your eight jobs" is inviting
	// the wrong one, and it is also the single most expensive block on that page
	// — every role's projects, printed to answer a question about this role.
	const rows = await rowsFor(resource.owner.parent, entity ?? null, actor);
	return rows.map((row) => parent.rowLabel(row));
}

/** "One of Backend, Frontend or Databases" — the check and the message it produces. */
function checkParent(
	resource: ProfileResource,
	name: ProfileResourceName,
	proposed: Record<string, unknown>,
	current: Record<string, unknown>
): { ok: true } | { ok: false; error: string } {
	const field = parentWireField(resource, name);
	if (!field || !(field in proposed)) return { ok: true };

	const groups = Array.isArray(current.parents) ? (current.parents as string[]) : null;
	// No list to check against is not a pass by omission: `apply` re-resolves the
	// name and refuses there too. It is a pass by *deferral*, and the only way to
	// reach it is a caller that did not read `current` first.
	if (!groups) return { ok: true };

	// The same matcher the write layer resolves with, not a second reading of the
	// same rule. While this compared labels itself it was the stricter of the two,
	// so it — not `findParentNamed` — decided what a name could reach, and a
	// caller sending the heading it had just read off the row was refused here
	// with the answer sitting in the list the refusal printed.
	const named = String(proposed[field] ?? '');
	const match = matchParentName(groups, named);
	if (match.kind === 'found') return { ok: true };

	const parent = PROFILE_RESOURCES[(resource.owner as { parent: ProfileResourceName }).parent];
	return {
		ok: false,
		error: parentNameRefusal(match, {
			named,
			parentLabel: parent.label,
			childLabel: resource.label,
			available: groups
		})
	};
}

/**
 * How a stored request keeps hold of the parent its fields name, for a section
 * filed under one. Undefined for the sections that are not. See
 * `CapabilityDef.parent` for why a name alone is not enough.
 *
 * `resolve` is the third reader of "which row does this name mean", after
 * `checkParent` above and the write layer's own. All three match through
 * `matchParentName` against the parent's `rowLabel`, so the row remembered here
 * is the row the write would have reached.
 *
 * `follow` hands the name back as the row's label in full, which the matcher
 * reads as an exact hit. Two parents with the same label are still refused
 * there, and rightly: the id says which one was meant, but nothing downstream
 * of a name can tell them apart, and the refusal says so.
 *
 * `verb` finishes "the role this was to be …": an add is added to its parent,
 * an edit is moved to it.
 */
function parentHold(
	name: ProfileResourceName,
	verb: 'added to' | 'moved to'
): CapabilityDef['parent'] {
	const resource = PROFILE_RESOURCES[name];
	if (resource.owner.via !== 'parent') return undefined;

	const parentName = resource.owner.parent;
	const parent = PROFILE_RESOURCES[parentName];
	const field = wireName(name, resource.owner.nameField);

	return {
		resolve: async (fields, actor) => {
			const named = fields[field];
			if (typeof named !== 'string' || named.trim() === '') return null;

			const rows = await readOwnedRows(parentName, { profileId: actor.profileId });
			const labelled = rows.map((row) => ({ id: Number(row.id), label: parent.rowLabel(row) }));
			const match = matchParentName(
				labelled.map((entry) => entry.label),
				named
			);
			if (match.kind !== 'found') return null;

			return labelled.find((entry) => entry.label === match.label)?.id ?? null;
		},

		follow: async (fields, parentId, actor) => {
			// A request that never named a parent has none to follow.
			if (!(field in fields)) return { ok: true, fields };

			// Read against the actor, like every other row here: the id came out of
			// a stored request, and a stored request is not trusted on the way back.
			const row = await readOwnedRow(parentName, { profileId: actor.profileId }, parentId);
			if (!row) {
				return {
					ok: false,
					error: `The ${parent.label} this was to be ${verb} is no longer there.`
				};
			}
			return { ok: true, fields: { ...fields, [field]: parent.rowLabel(row) } };
		}
	};
}

/**
 * Refuse an add of an entry the model was just shown it already has.
 *
 * ## Why prose was not enough
 *
 * The add contract already ends with the inventory and "do not propose a
 * duplicate of anything already in one". That instruction lost an argument it
 * should have won: asked to revise a project it had proposed one turn earlier
 * and the user had accepted, the assistant proposed adding it again — with the
 * duplicate name sitting first in that very list, and first in the edit verb's
 * target list a few hundred characters above it. Two copies of one project,
 * differing only in wording, on every document.
 *
 * The cause is fixed elsewhere (a turn's proposals now come back with their
 * outcome, so "you already added that" is a fact in the transcript rather than
 * something to infer from a list). This is the floor under it: the same rule
 * the contract states, enforced where a refusal is possible instead of asked
 * for where it can only be obeyed.
 *
 * ## Where the comparison comes from
 *
 * The labels — the exact strings the model was shown — rather than a column
 * chosen per section. Sections name themselves differently (`name` here,
 * `description` there, `area` and `institution` joined), and `rowLabel` is
 * already the one place that knows which; comparing anything else would be a
 * second answer to a question the declaration has settled. It also keeps the
 * check honest about what it is: not "is this the same entry" — nothing here
 * can know that — but "did you propose a duplicate of a line in the list",
 * which is what was asked of the model in words.
 *
 * ## Two entries sharing a truncated label are not a duplicate
 *
 * `short()` cuts a label at 60 characters, so an achievement's label is the
 * head of its description and two unrelated achievements can open identically.
 * A truncated label is a prefix, and a prefix match is not an identity, so a
 * refusal is only issued when neither side was cut. That leaves the long-text
 * sections unguarded here, which is the correct amount of guarding available
 * from the data this has — and they are also the sections where a genuine
 * second entry is most likely.
 *
 * Nothing is refused when there is no inventory to check against, the same way
 * `checkParent` passes when it has no list: both are deferrals, not exemptions.
 */
function checkDuplicate(
	resource: ProfileResource,
	name: ProfileResourceName,
	allowed: Record<string, FieldSpec>,
	proposed: Record<string, unknown>,
	current: Record<string, unknown>
): { ok: true } | { ok: false; error: string } {
	const grouped = current.existingByGroup as Record<string, string[]> | undefined;
	const flat = Array.isArray(current.existing) ? (current.existing as string[]) : null;
	if (!grouped && !flat) return { ok: true };

	// The row this proposal would produce, labelled by whichever function built
	// the list it is being compared against — the grouped inventory prints short
	// labels, because a row's group is already the line it sits on.
	const row = toColumns(name, allowed, proposed) as unknown as SectionRow;
	const label = grouped ? (resource.shortLabel ?? resource.rowLabel)(row) : resource.rowLabel(row);
	if (label.trim() === '' || label.endsWith('…')) return { ok: true };

	const parentField = parentWireField(resource, name);
	const group = grouped
		? Object.keys(grouped).find(
				(key) =>
					key.trim().toLowerCase() ===
					String(proposed[parentField ?? ''] ?? '')
						.trim()
						.toLowerCase()
			)
		: null;
	const existing = grouped ? (group ? (grouped[group] ?? []) : []) : (flat ?? []);

	const match = existing.find(
		(entry) => !entry.endsWith('…') && entry.trim().toLowerCase() === label.trim().toLowerCase()
	);
	if (!match) return { ok: true };

	// Addressed to both readers this reaches. It is shown to the user, under the
	// reply that promised them the change (see renderDropNotice), and it is
	// stored with that reply — so it is also what the model reads next turn,
	// where "correct that one" is the move it has a capability for.
	//
	// No full stop at the end: `renderDropNotice` adds one. Every other refusal
	// in this layer is written the same way, bar `checkParent`, which is where
	// the stray ".." in the drop notice comes from.
	return {
		ok: false,
		error:
			`"${match}" is already ${group ? `a ${resource.label} under ${group}` : `in their ${resource.title.toLowerCase()}`}. ` +
			`Propose a correction to that one instead of adding a second copy — ` +
			`if it really is a separate entry, it can be added from the page itself`
	};
}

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
function contractFor(resource: ProfileResource, name: ProfileResourceName): string {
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
 * What the model sees of a row's current values.
 *
 * Long texts are shown as a length rather than in full, the same way the job
 * long-text capability does it and for the same reason: the texts themselves
 * already reach the model through the `profile` context source, which is built
 * from the profile and its work experiences. Printing them again here would
 * spend the budget twice to say the same thing, next to a profile blob that is
 * already the largest block in the prompt.
 */
const INLINE_LIMIT = 160;

/**
 * `parents` rides along in `current` without being a field, so it is rendered
 * as what it is — the groups this row could be filed under — rather than as a
 * value someone could propose a new version of. The row's languages ride the
 * same way; see `LANGUAGES_KEY`.
 */
const NOT_A_VALUE = new Set(['parents', LANGUAGES_KEY]);

/**
 * How much of a translation the model is shown before it is not shown at all.
 *
 * Far more than `INLINE_LIMIT`, because a long English value is in the profile
 * block above and a translation is nowhere else in the prompt. 800 covers the
 * longest measured on the profile this was built against, a 633-character Dutch
 * role summary. Past it the value is described rather than cut: a model shown
 * half a text and asked to edit it sends back half a text.
 */
const TRANSLATION_INLINE_LIMIT = 800;

function renderState(current: Record<string, unknown>): string {
	const lines = Object.entries(current)
		.filter(([field]) => !NOT_A_VALUE.has(field))
		.map(([field, value]) => {
			if (value === null || value === undefined || value === '') return `  - ${field}: (not set)`;
			if (Array.isArray(value)) return `  - ${field}: ${value.join(', ')}`;

			const text = String(value);
			if (parseTranslationField(field)) {
				return text.length > TRANSLATION_INLINE_LIMIT
					? `  - ${field}: ${text.length} characters, too long to show here; translate the ` +
							`English afresh rather than editing it`
					: `  - ${field}: ${text}`;
			}
			return text.length > INLINE_LIMIT
				? `  - ${field}: ${text.length} characters, shown in full in their profile above`
				: `  - ${field}: ${text}`;
		});

	const groups = Array.isArray(current.parents) ? (current.parents as string[]) : null;

	return [
		`Current values:\n\n${lines.join('\n')}`,
		groups
			? `\n\nWhat it can be filed under, named exactly as written:\n\n${groups
					.map((group) => `  - ${group}`)
					.join('\n')}`
			: ''
	]
		.join('')
		.trimEnd();
}

/**
 * The languages this profile writes this section in, and one row's
 * translations in them.
 *
 * Nothing is read for a section with nothing translatable, and only the
 * language list for a profile that has never translated anything — which is
 * most of them, and which this keeps at one indexed query.
 */
async function translationsOf(
	name: ProfileResourceName,
	id: number | null,
	actor: CapabilityActor
): Promise<{ languages: string[]; values: Record<string, string> }> {
	if (translatableColumns(name).length === 0) return { languages: [], values: {} };

	const languages = await translatedLocales(actor.profileId);
	if (languages.length === 0 || id === null) return { languages, values: {} };

	const values = (await readTranslations(actor.profileId, name, [id], languages)).get(id) ?? {};
	return { languages, values };
}

/**
 * A row's values as the model and the card read them: each column, followed by
 * its translation in every language the profile has started.
 *
 * Null where a translation has not been written, rather than absent. That is
 * what lets a model fill one — a field missing from `current` is refused by
 * `validate` as a language nobody started — and what makes filling it read as
 * additive to the tiering, which asks whether the value being replaced is blank.
 */
function valuesWithTranslations(
	name: ProfileResourceName,
	columns: string[],
	row: SectionRow | null,
	translations: { languages: string[]; values: Record<string, string> }
): Record<string, unknown> {
	const translatable = translatableColumns(name);
	const values: Record<string, unknown> = {};

	for (const column of columns) {
		values[wireName(name, column)] = row?.[column] ?? null;
		if (!translatable.includes(column)) continue;
		for (const locale of translations.languages) {
			const field = translationField(name, column, locale);
			values[field] = translations.values[field] ?? null;
		}
	}

	if (translations.languages.length > 0) values[LANGUAGES_KEY] = translations.languages;
	return values;
}

/**
 * The translation half of a change, checked: the refusals `translationRefusal`
 * makes, then each new translation against the rule its English column is held
 * to. An achievement's 255 characters are a limit on the line, whatever
 * language it is written in.
 */
function checkTranslations(
	name: ProfileResourceName,
	proposed: Record<string, unknown>,
	current: Record<string, unknown>
): { ok: true } | { ok: false; error: string } {
	const refusal = translationRefusal(name, proposed, current, languagesOf(current));
	if (refusal) return { ok: false, error: refusal };

	for (const [field, value] of Object.entries(translationsIn(name, proposed))) {
		if (value === null || value === undefined || value === '') continue;
		const column = parseTranslationField(field)?.column as string;
		const checked = validatePatch(name, { [column]: value });
		if (!checked.ok) return { ok: false, error: `${field}: ${checked.error}` };
	}

	return { ok: true };
}

/**
 * What one listed row already holds in other languages, as its list line says
 * it: "Dutch: text, author_position".
 *
 * Only a list needs this. A page about one row shows its translations among
 * its current values; a list shows labels, and without a note a model changing
 * a listed row's English has no way to know there is a Dutch version to keep in
 * step with it.
 */
function translationNote(name: ProfileResourceName, values: Record<string, string>): string {
	const byLanguage = new Map<string, string[]>();
	for (const field of Object.keys(values)) {
		const translation = parseTranslationField(field);
		if (!translation || translation.section !== name) continue;
		byLanguage.set(translation.locale, [
			...(byLanguage.get(translation.locale) ?? []),
			translation.column
		]);
	}

	return [...byLanguage]
		.map(([locale, columns]) => `${localeLabel(locale)}: ${columns.join(', ')}`)
		.join('; ');
}

/**
 * The generated sections' answer to `CapabilityDef.translations`: the
 * profile's languages, and for a list, what each row already has in them.
 */
async function sectionTranslations(
	name: ProfileResourceName,
	targets: CapabilityTarget[],
	actor: CapabilityActor,
	withNotes: boolean
): Promise<{ languages: string[]; notes: Record<number, string> }> {
	const { languages } = await translationsOf(name, null, actor);
	if (languages.length === 0 || !withNotes || targets.length < 2) return { languages, notes: {} };

	const held = await readTranslations(
		actor.profileId,
		name,
		targets.map((t) => t.id),
		languages
	);
	const notes: Record<number, string> = {};
	for (const [id, values] of held) {
		const note = translationNote(name, values);
		if (note) notes[id] = note;
	}
	return { languages, notes };
}

/**
 * The sections between this one and the profile, nearest first.
 *
 * A role's projects are one away, a project's technologies two. Both are
 * "part of" the role whose page the user is on, and that is the relation the
 * two functions below need: which rows a page is about, and whether a verb
 * belongs on it at all.
 */
function ancestorsOf(name: ProfileResourceName): ProfileResourceName[] {
	const { owner } = PROFILE_RESOURCES[name];
	return owner.via === 'parent' ? [owner.parent, ...ancestorsOf(owner.parent)] : [];
}

/**
 * The sections whose rows hang directly off this one.
 *
 * Direct children only, and that is not a shortcut: a grandchild hangs off a
 * child, so a row with no children has no descendants either. One level is the
 * whole answer to "would deleting this take anything with it".
 */
function childSectionsOf(name: ProfileResourceName): ProfileResourceName[] {
	return PROFILE_RESOURCE_NAMES.filter((child) => {
		const { owner } = PROFILE_RESOURCES[child];
		return owner.via === 'parent' && owner.parent === name;
	});
}

/**
 * The sections that have gained a row under this one, named as the applicant
 * would recognise them.
 *
 * Asked against a fresh read rather than the log, because what matters is what
 * is hanging off the row *now* — a child added through the page leaves no
 * capability entry behind, and it would be taken by the cascade just the same.
 */
async function childrenUnder(
	name: ProfileResourceName,
	id: number,
	actor: CapabilityActor
): Promise<string[]> {
	const found: string[] = [];

	for (const child of childSectionsOf(name)) {
		const under = await idsUnder(child, { resource: name, id }, actor);
		if (under && under.size > 0) {
			found.push(`${under.size} ${PROFILE_RESOURCES[child].title.toLowerCase()}`);
		}
	}

	return found;
}

/**
 * How many rows of each section hang off this one, at any depth: a role's
 * achievements, technologies and projects, and those projects' technologies.
 *
 * For a request to delete the row, whose card has to say what the cascade takes
 * along. `childrenUnder` answers a different question (is anything there at
 * all) and stops at one level, which is enough for a refusal and not for a list.
 */
export async function descendantCounts(
	name: ProfileResourceName,
	id: number,
	actor: CapabilityActor
): Promise<Array<{ resource: ProfileResourceName; count: number }>> {
	const counts: Array<{ resource: ProfileResourceName; count: number }> = [];

	const walk = async (section: ProfileResourceName): Promise<void> => {
		for (const child of childSectionsOf(section)) {
			const under = await idsUnder(child, { resource: name, id }, actor);
			if (under && under.size > 0) {
				counts.push({ resource: child, count: under.size });
				await walk(child);
			}
		}
	};

	await walk(name);
	return counts;
}

/**
 * The ids of this section's rows that are, or descend from, the row the page is
 * about — or null when the page is about something else entirely.
 *
 * Walks down from the entity rather than up from each row, so it costs one read
 * per level rather than one per row, and so the answer for a grandchild is the
 * intersection of two levels rather than a special case.
 */
async function idsUnder(
	name: ProfileResourceName,
	entity: { resource: ProfileResourceName; id: number },
	actor: CapabilityActor
): Promise<Set<number> | null> {
	if (name === entity.resource) return new Set([entity.id]);

	const { owner } = PROFILE_RESOURCES[name];
	if (owner.via !== 'parent') return null;

	const above = await idsUnder(owner.parent, entity, actor);
	if (!above) return null;

	const rows = await readOwnedRows(name, { profileId: actor.profileId });
	return new Set(
		rows.filter((row) => above.has(Number(row[owner.key]))).map((row) => Number(row.id))
	);
}

/**
 * Every row of this section the model may name here.
 *
 * On a page about one role, that is that role's projects — not every project on
 * the profile. Without this the list on /profile/work-experience/8 would be the
 * projects of all twelve roles, which is both the wrong offer (the user is
 * looking at one job) and, at a line each, most of what the page's capability
 * budget buys.
 *
 * A page about nothing in particular, or about an unrelated section, falls
 * through to the whole list — which is the behaviour every section had before
 * there were children.
 */
async function rowsFor(
	name: ProfileResourceName,
	entity: ContextEntity | null,
	actor: CapabilityActor
): Promise<SectionRow[]> {
	const rows = await readOwnedRows(name, { profileId: actor.profileId });
	if (entity?.type !== 'profile_section') return rows;

	const allowed = await idsUnder(name, entity, actor);
	return allowed ? rows.filter((row) => allowed.has(Number(row.id))) : rows;
}

/** Read the row this capability is about, or null if it is gone or not theirs. */
async function target(
	name: ProfileResourceName,
	id: number,
	actor: CapabilityActor
): Promise<{ row: SectionRow; target: CapabilityTarget } | null> {
	const row = await readOwnedRow(name, { profileId: actor.profileId }, id);
	if (!row) return null;
	return { row, target: targetFor(name, row) };
}

/**
 * A row as a capability target: its label, and — where the label says more than
 * the row does — the row's own name for the matcher to narrow on.
 */
function targetFor(name: ProfileResourceName, row: SectionRow): CapabilityTarget {
	const resource = PROFILE_RESOURCES[name];
	return {
		id: row.id,
		label: resource.rowLabel(row),
		...(resource.shortLabel ? { match: resource.shortLabel(row) } : {})
	};
}

function editCapability(name: ProfileResourceName): CapabilityDef {
	const resource = PROFILE_RESOURCES[name];
	const fields = assistantFields(resource);

	return {
		title: `Correct this ${resource.label}`,

		/**
		 * The row the page is about. Nothing else resolves: a section page shows
		 * one row, and a capability for a different section on the same page has
		 * no target and drops out of the turn.
		 */
		resolve: async (entity, actor) => {
			if (entity?.type !== 'profile_section' || entity.resource !== name) return null;
			return (await target(name, entity.id, actor))?.target ?? null;
		},

		/**
		 * Every row of this section, for a page that is about the list rather than
		 * one entry — the languages page, not one language. Tried only when
		 * `resolve` came back empty, so a detail page still keeps its own row and
		 * the model is never offered a choice it did not need.
		 */
		resolveMany: async (entity, actor) => {
			const rows = await rowsFor(name, entity, actor);
			return rows.map((row) => targetFor(name, row));
		},

		/**
		 * Asked again against a fresh read, never against the resolved target.
		 * A proposal can sit in a resumable thread for twelve hours, and a row
		 * can be deleted or a profile switched inside that window.
		 */
		authorize: async (t, actor) =>
			(await readOwnedRow(name, { profileId: actor.profileId }, t.id)) !== null,

		/**
		 * Read against the actor, not by id alone. A job is readable by anyone
		 * signed in, so the hand-written capabilities can look one up bare; a
		 * profile row read that way would put another applicant's history into
		 * this one's prompt.
		 */
		current: async (t, actor, entity) => {
			const [row, groups, translations] = await Promise.all([
				readOwnedRow(name, { profileId: actor.profileId }, t.id),
				parentLabels(resource, actor, entity),
				translationsOf(name, t.id, actor)
			]);
			return {
				...valuesWithTranslations(name, Object.keys(fields), row, translations),
				...(groups ? { parents: groups } : {})
			};
		},

		fields: {
			...Object.fromEntries(
				Object.entries(fields).map(([column, spec]) => [wireName(name, column), spec.kind])
			),
			...translationFieldKinds(name)
		},

		contract: contractFor(resource, name),

		renderState,

		validate: (proposed, current) => {
			const group = checkParent(resource, name, proposed, current);
			if (!group.ok) return group;

			const translated = checkTranslations(name, proposed, current);
			if (!translated.ok) return translated;

			const checked = validatePatch(name, toColumns(name, fields, proposed));
			return checked.ok ? { ok: true } : { ok: false, error: checked.error };
		},

		// An edit that names a parent moves the row there.
		parent: parentHold(name, 'moved to'),

		translations: (targets, actor) => sectionTranslations(name, targets, actor, true),

		/**
		 * Write the old values back. Same path as the edit itself, so ownership,
		 * coercion and validation are all re-asked — a log row records what
		 * happened, it does not authorize anything.
		 *
		 * A translation comes back the same way, and one that was not there before
		 * comes back as not there: its before-image is null, and null removes it.
		 */
		revert: async (t, previous, actor) => {
			const patch = toColumnsFromRecord(name, fields, previous);
			const translations = translationsIn(name, previous);
			// An empty patch is a before-image this capability cannot read, not a
			// change with nothing in it: `updateRow` would write nothing and report
			// success, and the history would mark the change undone.
			if (Object.keys(patch).length === 0 && Object.keys(translations).length === 0) {
				throw new Error(`edit_${name} recorded no fields this can put back`);
			}

			if (Object.keys(patch).length > 0) {
				const result = await updateRow(name, { profileId: actor.profileId }, t.id, patch);
				if (!result.ok) {
					throw new Error(`edit_${name} could not be undone: ${result.error}`);
				}
			}
			await writeTranslations(actor.profileId, name, t.id, translations);
		},

		apply: async (t, proposed, _current, actor) => {
			const columns = toColumns(name, fields, proposed);
			const translations = translationsIn(name, proposed);

			// The English first, so a refusal at write time leaves the translation
			// describing the English that is still there. A change of translations
			// alone skips it; `writeTranslations` asks about ownership itself.
			if (Object.keys(columns).length > 0 || Object.keys(translations).length === 0) {
				const result = await updateRow(name, { profileId: actor.profileId }, t.id, columns);

				// authorize and validate both passed moments ago, so a refusal here is
				// a race — the row deleted, the profile switched — not a bad proposal.
				if (!result.ok) {
					throw new Error(`edit_${name} refused at write time: ${result.error}`);
				}
			}
			await writeTranslations(actor.profileId, name, t.id, translations);
		}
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
function hiddenField(name: ProfileResourceName): string | null {
	// Nothing to ask for where every new entry starts off the documents.
	if (PROFILE_RESOURCES[name].startsOffDocuments) return null;
	return (HIDEABLE_RESOURCES as readonly string[]).includes(name) ? wireName(name, 'hidden') : null;
}

/**
 * Add an entry to a section.
 *
 * The target is the PROFILE, not a row — there is no row yet. That is the same
 * shape `add_activity_record` uses for the same reason, and it is why an add is
 * live on a section's list page and on one entry's page alike: "add another
 * role" means the same thing from both.
 *
 * `current` is what the section already holds rather than a diff, so the model
 * can tell "they have told me something new" from "that is already the third
 * item on this list". Adding a language they already have is the failure this
 * exists to prevent.
 */
function addCapability(name: ProfileResourceName): CapabilityDef {
	const resource = PROFILE_RESOURCES[name];
	const fields = assistantFields(resource);
	const hidden = hiddenField(name);

	return {
		title: `Add a ${resource.label}`,

		// The profile itself, on any page of this section — or of a section this
		// one hangs off, since a role's page is where its projects are added.
		// Nothing to resolve from the URL: an add has no row to name.
		resolve: async (entity, actor) =>
			entity?.type === 'profile_section' &&
			entity.resource !== name &&
			!ancestorsOf(name).includes(entity.resource)
				? null
				: { id: actor.profileId, label: `their ${resource.title.toLowerCase()}` },

		authorize: async (t, actor) => t.id === actor.profileId,

		parent: parentHold(name, 'added to'),

		// The languages only: an add names no row, so there is nothing to note.
		translations: (targets, actor) => sectionTranslations(name, targets, actor, false),

		/**
		 * The undo names the row, where the proposal named the profile.
		 *
		 * `apply` hands back the row it made and `executeCapability` logs that in
		 * preference to the target it was addressed to, so `authorize` above —
		 * which vets a profile id — would refuse every undo as "no longer yours".
		 *
		 * Read against the actor's profile rather than by id alone, so this is
		 * the same ownership rule asked of a different row.
		 */
		authorizeRevert: async (t, actor) =>
			(await readOwnedRow(name, { profileId: actor.profileId }, t.id)) !== null,

		current: async (_t, actor, entity) => {
			const [rows, groups, { languages }] = await Promise.all([
				rowsFor(name, entity ?? null, actor),
				parentLabels(resource, actor, entity),
				translationsOf(name, null, actor)
			]);
			// No values to pair them with — the row does not exist yet — so only the
			// languages it may arrive in, for `validate` to hold a translation to.
			const translatable = languages.length > 0 ? { [LANGUAGES_KEY]: languages } : {};
			if (!groups) return { existing: rows.map((row) => resource.rowLabel(row)), ...translatable };

			// By group, the way the page shows them. A flat list would repeat the
			// group on every line — a skill's label carries it — which on a profile
			// with a hundred skills is most of this block spent on the word
			// "Backend". Measured at 2,800 characters flat against 1,200 grouped.
			const inventory: Record<string, string[]> = Object.fromEntries(
				groups.map((group) => [group, []])
			);
			for (const row of rows) {
				const group = String(row[(resource.owner as { nameField: string }).nameField] ?? '');
				(inventory[group] ??= []).push((resource.shortLabel ?? resource.rowLabel)(row));
			}

			return { existingByGroup: inventory, parents: groups, ...translatable };
		},

		fields: {
			...Object.fromEntries(
				Object.entries(fields).map(([column, spec]) => [wireName(name, column), spec.kind])
			),
			...translationFieldKinds(name),
			...(hidden ? { [hidden]: 'boolean' as const } : {})
		},

		contract: `${contractFor(resource, name)}

This one ADDS a new ${resource.label} rather than changing an existing one, so
every field you send is the new entry's own. ${
			resource.required.length > 0
				? `You must give ${resource.required
						.map((column) => `"${wireName(name, column)}"`)
						.join(
							' and '
						)} — without ${resource.required.length > 1 ? 'them' : 'it'} there is nothing to show in the list, and the proposal is discarded.`
				: ''
		}${
			hidden
				? `

Send "${hidden}": true only when they ask for it kept off their CVs. It is
added hidden: on no CV or export, still counted for job matching, and they
can show it from their ${resource.page.name} page.`
				: resource.startsOffDocuments
					? `

It is added off their CVs; they turn on the ones they want printed.`
					: ''
		}

${CHECK_BEFORE_ADDING}`,

		renderState: (current) => {
			const groups = Array.isArray(current.parents) ? (current.parents as string[]) : null;

			// A parent-owned section prints its inventory by parent, which is both
			// what the page looks like and where a new entry has to go — so the two
			// things the model needs are one list rather than two.
			if (groups) {
				// The parent's own noun, never "group". A project filed under a role
				// is not in a group of anything, and six sections have a parent now
				// where only skills did when this said otherwise.
				const parent =
					PROFILE_RESOURCES[(resource.owner as { parent: ProfileResourceName }).parent];

				if (groups.length === 0) {
					return (
						`They have no ${parent.label} to file one under yet, so there is nothing you ` +
						`can add here until one exists. Propose adding a ${parent.label} first.`
					);
				}

				const inventory = (current.existingByGroup ?? {}) as Record<string, string[]>;
				const lines = groups.map(
					(group) =>
						`  - ${group}: ${inventory[group]?.length ? inventory[group].join(', ') : '(empty)'}`
				);

				// No plural of the parent's label anywhere here: `label` is singular and
				// naive pluralisation produces "skill categorys". The list that
				// follows says what these are, and each field's own note names the
				// parent in words the declaration chose.
				return `File it under one of these, named exactly as written, and do not propose
a duplicate of anything already in one:\n\n${lines.join('\n')}`;
			}

			const existing = Array.isArray(current.existing) ? (current.existing as string[]) : [];
			if (existing.length === 0) return `They have no ${resource.title.toLowerCase()} yet.`;

			return `Already there — do not propose a duplicate of any of these:\n\n${existing
				.map((label) => `  - ${label}`)
				.join('\n')}`;
		},

		// A create, so every required field must be present rather than merely
		// non-empty where mentioned.
		validate: (proposed, current) => {
			const group = checkParent(resource, name, proposed, current);
			if (!group.ok) return group;

			const checked = validatePatch(name, toColumns(name, fields, proposed), true);
			if (!checked.ok) return { ok: false, error: checked.error };

			// There is no row to hold the English yet, so a translation is refused
			// unless its English arrives in the same change.
			const translated = checkTranslations(name, proposed, current);
			if (!translated.ok) return translated;

			// Last, because a duplicate of a row that does not have a valid name yet
			// is not the interesting thing wrong with it — and because this reads
			// the label the proposal would produce, which is only meaningful once
			// the fields behind it have been checked.
			//
			// Runs in both places `validate` runs, and the second is not redundant:
			// two turns can each propose the same addition while neither has been
			// accepted, and it is the Apply button on the second card — not the
			// model — that would then make the duplicate.
			return checkDuplicate(resource, name, fields, proposed, current);
		},

		/**
		 * Take back a row this add made, which means deleting it.
		 *
		 * The only reverse an add has. Everything the hide-not-delete rule was
		 * protecting is still protected, because this is not the general delete
		 * that rule refused: the row is one the registry created, its content is
		 * in the log, and the two ways a delete loses something nobody chose are
		 * checked before it runs.
		 *
		 * **Something hanging off it.** Every child table cascades on the parent's
		 * delete, so undoing an added role would silently take its achievements,
		 * technologies and projects with it — the four-table case the rule was
		 * written about. Refused instead, naming what is under there, because an
		 * undo that removes work the applicant did afterwards is not an undo.
		 *
		 * **Work done to the row itself.** Asked of the row, not of the log, and
		 * that is the whole point: `revertEdit`'s ordering rule only sees changes
		 * that were *recorded*, and not every page records one. The skills page
		 * writes through Drizzle directly rather than the write layer, so an
		 * applicant who retyped a skill's years leaves no entry behind and the
		 * ordering rule waves the undo through onto their edit. `createRow`
		 * leaves `date_updated` null and every later write sets it, so the row
		 * itself answers a question the history cannot.
		 *
		 * Both refusals fall through to the same place the feed already sends an
		 * un-undoable change, so the cost of being strict here is a sentence
		 * naming a page, and the cost of being lax is deleting something nobody
		 * chose to delete.
		 *
		 * `deleteRow` is called without a `source`, so it records nothing — the
		 * undo is one entry in the feed, marked reverted, and not a second entry
		 * saying something was deleted. Same reason the other two reverts pass a
		 * bare actor.
		 */
		revert: async (t, _previous, actor) => {
			const byHand = `Delete it from your ${resource.page.name} page instead.`;

			const row = await readOwnedRow(name, { profileId: actor.profileId }, t.id);
			if (row?.date_updated) {
				throw new Error(
					`This ${resource.label} has been changed since it was added, and undoing ` +
						`the add would delete it along with that change. ${byHand}`
				);
			}

			// The same question of its translations, which live in another table and
			// so never touch `date_updated`. The add stamped its own with the row's
			// `date_created`; anything stamped otherwise was written since.
			const created = row?.date_created instanceof Date ? row.date_created : null;
			if (created && (await translatedSince(actor.profileId, name, t.id, created))) {
				throw new Error(
					`This ${resource.label}'s translation has been changed since it was added, and ` +
						`undoing the add would delete it along with that change. ${byHand}`
				);
			}

			const children = await childrenUnder(name, t.id, actor);
			if (children.length > 0) {
				throw new Error(
					`This ${resource.label} has ${children.join(' and ')} filed under it now, ` +
						`and deleting it would take ${children.length > 1 ? 'them' : 'it'} too. ` +
						`Remove ${children.length > 1 ? 'those' : 'that'} first, or delete the ` +
						`${resource.label} itself from your ${resource.page.name} page.`
				);
			}

			// Its translations go with it, through the table's delete trigger (see
			// `profile_version_overrides` in schema.ts).
			const result = await deleteRow(name, { profileId: actor.profileId }, t.id);
			if (!result.ok) {
				throw new Error(`add_${name} could not be undone: ${result.error}`);
			}
		},

		apply: async (_t, proposed, _current, actor) => {
			const result = await createRow(
				name,
				{ profileId: actor.profileId },
				toColumns(name, fields, proposed),
				// `true` exactly: the value has been through `coerceValue`, which turns
				// a "yes" into true and anything it cannot read into null.
				{ hidden: hidden !== null && proposed[hidden] === true }
			);
			if (!result.ok) {
				throw new Error(`add_${name} refused at write time: ${result.error}`);
			}

			// Stamped with the row's own creation time, which is what lets undoing
			// this add tell its translations from one written afterwards.
			const translations = translationsIn(name, proposed);
			if (Object.keys(translations).length > 0) {
				const created = result.row.date_created;
				await writeTranslations(actor.profileId, name, result.id, translations, {
					stamp: created instanceof Date ? created : new Date()
				});
			}

			// The row, so the change is recorded against the thing that appeared
			// rather than against the profile this was addressed to — and so a
			// thread can name it next turn instead of proposing it a second time.
			return targetFor(name, result.row);
		}
	};
}

/**
 * Take an entry off every document, reversibly.
 *
 * No fields: naming the row is the whole of the proposal. That is why
 * `executeCapability` only refuses an empty payload for a capability that asked
 * for values — this one asked for none and is complete without them.
 *
 * `current` returns the row in full even though nothing is being written to it,
 * because that is what the card has to show. A hide card that said only
 * "Spanish" would be asking someone to accept the removal of something they
 * cannot see; the person deciding needs to read what goes.
 */
function hideCapability(name: HideableResourceName): CapabilityDef {
	const resource = PROFILE_RESOURCES[name];
	const editor = editCapability(name);

	return {
		title: `Hide this ${resource.label}`,

		// Same targeting as the edit verb: the page's row where there is one, and
		// otherwise every row for the model to name.
		resolve: editor.resolve,
		resolveMany: editor.resolveMany,
		authorize: editor.authorize,
		current: editor.current,

		fields: {},

		contract: `You may propose hiding one of their ${resource.title.toLowerCase()}.

Hiding takes it off every CV and every export. It is NOT deleted — they can put
it back from their ${resource.page.name} page — but it stops appearing
everywhere until they do, so propose it only when they have asked for it rather
than because it looks weak to you. A ${resource.label} they are not proud of is
still theirs to decide about.${resource.hideNote ? `\n\n${resource.hideNote}` : ''}

This proposal carries no fields. Name the entry and say why in the rationale;
there is nothing to write.`,

		renderState: (current) => {
			// The English only. A hide takes the whole entry off, whatever language it
			// is read in, and its translations would double this list to say so.
			const shown = Object.entries(current)
				.filter(([field]) => !NOT_A_VALUE.has(field) && !parseTranslationField(field))
				.filter(([, value]) => value !== null && value !== undefined && value !== '')
				.map(([field, value]) => `  - ${field}: ${String(value).slice(0, INLINE_LIMIT)}`);
			return shown.length > 0 ? `What hiding this would take off:\n\n${shown.join('\n')}` : '';
		},

		validate: () => ({ ok: true }),

		describeChanges: () => documentsChange(false),

		...tagRestore(name, 'hide'),

		apply: async (t, _proposed, _current, actor) => {
			const result = await setRowVisible(name, { profileId: actor.profileId }, t.id, false);
			if (!result.ok) {
				throw new Error(`hide_${name} refused at write time: ${result.error}`);
			}
		}
	};
}

/**
 * Put a hidden entry back on every document, reversibly.
 *
 * Offered only for rows that ARE hidden, on both surfaces, and that narrowing is
 * the design rather than a filter on top of it. In the chat it is what makes
 * the verb nearly free: a page about a visible row has nothing to show, so the
 * verb drops out of the turn instead of adding a contract to a block that is
 * ratcheted (the busiest role page had 949 characters left when this arrived),
 * and a list of the hidden rows is short where the section's own list is every
 * row. Over MCP the same narrowing turns "show this" on a visible entry into a
 * refusal that says why, rather than a request somebody has to open to find it
 * does nothing.
 *
 * A detail page offers its own row or nothing: `rowsFor` narrows the list to
 * the row the page is about, so a visible role's page does not fall through to
 * every hidden role on the profile. That row's values are already on the page,
 * in the edit verb's state, so this prints one line rather than the row again.
 *
 * It lifts the `!resume` + `!cv` pair and nothing else (see `setProfileOnly`):
 * an entry taken off the site stays off it, a version tag stays where it was,
 * and a child hidden on its own stays hidden when its parent comes back.
 */
function showCapability(name: HideableResourceName): CapabilityDef {
	const resource = PROFILE_RESOURCES[name];
	const editor = editCapability(name);
	const hidden = (row: SectionRow) => isHiddenFromDocuments(row.tags as string[] | null);

	// Said only where it can happen: a section with hideable children.
	const children = childSectionsOf(name).some((child) =>
		(HIDEABLE_RESOURCES as readonly string[]).includes(child)
	);

	return {
		title: `Show this ${resource.label} again`,

		resolve: async (entity, actor) => {
			if (entity?.type !== 'profile_section' || entity.resource !== name) return null;
			const found = await target(name, entity.id, actor);
			return found && hidden(found.row) ? found.target : null;
		},

		resolveMany: async (entity, actor) => {
			const rows = await rowsFor(name, entity, actor);
			return rows.filter(hidden).map((row) => targetFor(name, row));
		},

		authorize: editor.authorize,
		current: editor.current,

		fields: {},

		contract: `You may propose showing one of their hidden ${resource.title.toLowerCase()} again.

Showing puts it back on every CV and every export, undoing a hide. Only an entry
that is hidden now can be shown. Somebody chose to hide it, so propose this only
when they have asked for it, not because it looks useful to you.${
			children ? ' Anything inside it that was hidden on its own stays hidden.' : ''
		}

This proposal carries no fields. Name the entry and say why in the rationale.`,

		renderState: () => 'It is hidden now: it prints on no CV and no export.',

		validate: () => ({ ok: true }),

		describeChanges: () => documentsChange(true),

		...tagRestore(name, 'show'),

		apply: async (t, _proposed, _current, actor) => {
			const result = await setRowVisible(name, { profileId: actor.profileId }, t.id, true);
			if (!result.ok) {
				throw new Error(`show_${name} refused at write time: ${result.error}`);
			}
		}
	};
}

/**
 * The before-image and undo of a hide or a show: the row's document tags.
 *
 * The default before-image is the old values of the fields being written, and
 * neither verb writes a field — so without this the log would record `{}` and
 * an undo would have nothing to put back. Recording the whole array rather than
 * "it was visible" is what lets the undo restore a per-version tag the applicant
 * set by hand alongside it; see `setRowTags` for why the undo is exact rather
 * than the opposite verb.
 */
function tagRestore(
	name: HideableResourceName,
	verb: 'hide' | 'show'
): Required<Pick<CapabilityDef, 'beforeImage' | 'revert'>> {
	return {
		beforeImage: async (t, _current, actor) => {
			const row = await readOwnedRow(name, { profileId: actor.profileId }, t.id);
			return { tags: (row?.tags as string[] | null) ?? null };
		},

		revert: async (t, previous, actor) => {
			const tags = Array.isArray(previous.tags) ? (previous.tags as string[]) : null;
			const result = await setRowTags(name, { profileId: actor.profileId }, t.id, tags);
			if (!result.ok) {
				throw new Error(`${verb}_${name} could not be undone: ${result.error}`);
			}
		}
	};
}

/**
 * What a hide or a show does, as the one line its card lists.
 *
 * A card lists a proposal's changes by field, and neither verb has a field: the
 * tags that do it are the mechanism, not the change. So both cards listed
 * nothing, read "Nothing left to change", and offered no Apply button, which
 * left a hide the assistant proposed impossible to accept from the chat. This
 * names the change the way the applicant sees it, on the card and on the
 * approval page alike.
 */
function documentsChange(visible: boolean): ProposedChange[] {
	const [from, to] = visible ? ['Hidden', 'Shown'] : ['Shown', 'Hidden'];
	return [{ field: 'documents', label: 'CVs and exports', from, to }];
}

export const PROFILE_CAPABILITIES = Object.fromEntries([
	...PROFILE_RESOURCE_NAMES.flatMap((name) => [
		[`edit_${name}`, editCapability(name)],
		[`add_${name}`, addCapability(name)]
	]),
	...HIDEABLE_RESOURCES.flatMap((name) => [
		[`hide_${name}`, hideCapability(name)],
		[`show_${name}`, showCapability(name)]
	])
]) as Record<ProfileCapability, CapabilityDef>;
