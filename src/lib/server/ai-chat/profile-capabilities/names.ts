/**
 * What each profile section can have done to it, and the names of its fields.
 */
import {
	HIDEABLE_RESOURCES,
	PROFILE_RESOURCE_NAMES,
	type FieldSpec,
	type HideableResourceName,
	type ProfileResourceName
} from '#lib/server/profile/resources.ts';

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
export function wireName(resource: ProfileResourceName, column: string): string {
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
export function toColumnsFromRecord(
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
export function toColumns(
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
