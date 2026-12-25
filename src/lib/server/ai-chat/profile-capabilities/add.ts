/**
 * Adding an entry to a section.
 */
import {
	assistantFields,
	PROFILE_RESOURCES,
	type ProfileResourceName
} from '#lib/server/profile/resources.ts';
import { createRow, deleteRow, readOwnedRow, validatePatch } from '#lib/server/profile/write.ts';
import {
	LANGUAGES_KEY,
	translatedSince,
	translationFieldKinds,
	translationsIn,
	writeTranslations
} from '#lib/server/profile/section-translations.ts';
import type { CapabilityDef } from '../capabilities';
import { CHECK_BEFORE_ADDING } from '../contract-rules';
import { wireName, toColumns } from './names';
import { ancestorsOf, rowsFor, childrenUnder, targetFor } from './rows';
import { parentHold, parentLabels, checkParent, checkDuplicate } from './checks';
import { hiddenField, contractFor } from './contract';
import { sectionTranslations, translationsOf, checkTranslations } from './state';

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
export function addCapability(name: ProfileResourceName): CapabilityDef {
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
