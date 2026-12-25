/**
 * Changing an entry that is there.
 */
import {
	assistantFields,
	PROFILE_RESOURCES,
	type ProfileResourceName
} from '#lib/server/profile/resources.ts';
import { readOwnedRow, updateRow, validatePatch } from '#lib/server/profile/write.ts';
import {
	translationFieldKinds,
	translationsIn,
	writeTranslations
} from '#lib/server/profile/section-translations.ts';
import type { CapabilityDef } from '../capabilities';
import { wireName, toColumns, toColumnsFromRecord } from './names';
import { target, rowsFor, targetFor } from './rows';
import { parentLabels, checkParent, parentHold } from './checks';
import { contractFor } from './contract';
import {
	translationsOf,
	valuesWithTranslations,
	renderState,
	checkTranslations,
	sectionTranslations
} from './state';

export function editCapability(name: ProfileResourceName): CapabilityDef {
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
