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
	HIDEABLE_RESOURCES,
	PROFILE_RESOURCE_NAMES,
	PROFILE_RESOURCES,
	type HideableResourceName,
	type SectionRow
} from '#lib/server/profile/resources.ts';
import { readOwnedRow, setRowTags, setRowVisible } from '#lib/server/profile/write.ts';
import { parseTranslationField } from '#lib/server/profile/section-translations.ts';
import { isHiddenFromDocuments } from '#lib/profile-visibility.ts';
import type { CapabilityDef, ProposedChange } from './capabilities';
import type { ProfileCapability } from './profile-capabilities/names';
import { childSectionsOf, target, rowsFor, targetFor } from './profile-capabilities/rows';
import { NOT_A_VALUE, INLINE_LIMIT } from './profile-capabilities/state';
import { editCapability } from './profile-capabilities/edit';
import { addCapability } from './profile-capabilities/add';

export {
	type ProfileCapability,
	PROFILE_VERBS,
	verbsFor,
	PROFILE_CAPABILITY_NAMES,
	resourceForCapability
} from './profile-capabilities/names';
export { descendantCounts } from './profile-capabilities/rows';
export { sectionWriteGuide } from './profile-capabilities/contract';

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
