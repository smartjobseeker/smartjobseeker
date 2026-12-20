/**
 * How one section is changed, said where an agent reads the section.
 *
 * The generic verbs (generic.ts) take any section, so their schemas cannot list
 * a section's fields the way a tool per section did. `read_profile_section`
 * returns this instead: the field names an add and an edit take, which of them
 * an add must give, the translations, the entries a parent field may name, and
 * what a hide, a reorder and a delete cover here. An agent reads the section
 * before it writes to it anyway, for the entry's id or for what is already
 * there, so the guide arrives in the call it was going to make, and only for
 * the sections it touches.
 *
 * Every line comes from where the per-section tools took theirs: the field
 * lines from the contract's own builder, the scope notes from the reorder and
 * delete capabilities. A second wording here would be a second thing to keep in
 * step with what the write refuses.
 */

import type { Capability } from '#lib/server/ai-chat/capabilities.ts';
import { sectionWriteGuide } from '#lib/server/ai-chat/profile-capabilities.ts';
import { reorderScopeNote } from '#lib/server/ai-chat/reorder-capabilities.ts';
import { deleteScopeNote } from '#lib/server/ai-chat/delete-capabilities.ts';
import { PROFILE_RESOURCES, type ProfileResourceName } from '#lib/server/profile/resources.ts';
import { parentNames, type ProfileActor } from '#lib/server/profile/write.ts';
import { translatableColumns, translationField } from '#lib/server/profile/section-translations.ts';
import { localeLabel } from '#lib/resume-translations.ts';
import { genericToolsForSection } from './generic';
import { renderParents } from './tools';

export interface SectionGuide {
	/** Appended to the read's text, which is all some clients show a model. */
	text: string;
	/** The same, for a client that reads the structured result. */
	data: Record<string, unknown>;
}

export async function sectionGuide(
	name: ProfileResourceName,
	actor: ProfileActor,
	languages: string[],
	capabilities: readonly Capability[]
): Promise<SectionGuide | null> {
	const tools = genericToolsForSection(name, capabilities);
	if (tools.length === 0) return null;

	const resource = PROFILE_RESOURCES[name];
	const guide = sectionWriteGuide(name);
	const adds = tools.includes('add_entry');
	const edits = tools.includes('edit_entry');
	const parts: string[] = [`To change this section, the tools take section "${name}".`];
	const data: Record<string, unknown> = { tools };

	if (adds || edits) {
		const lines = guide.fields.map(({ line, required }) =>
			!required || !adds
				? line
				: line.endsWith('.')
					? `${line} An add must give it.`
					: `${line} — an add must give it.`
		);

		if (guide.hidden && adds) {
			lines.push(
				`- "${guide.hidden}" — add_entry only. true adds it hidden: on no CV or ` +
					`export, still counted for job matching. Send it only when they ask for it ` +
					`kept off their CVs.`
			);
		}

		// One line per language rather than one per field: a project has seven
		// translated fields, and the rule is the same for each.
		const translated = translatableColumns(name);
		const translations = translated.flatMap((column) =>
			languages.map((locale) => translationField(name, column, locale))
		);
		if (translated.length > 0) {
			for (const locale of languages) {
				lines.push(
					`- ${translated.map((column) => `"${translationField(name, column, locale)}"`).join(', ')} — ` +
						`what their ${localeLabel(locale)} CV prints in place of the field of the ` +
						`same name. When you change a field, change its translation too, or that ` +
						`CV keeps the old text. null removes one.`
				);
			}
		}

		const writers = [adds ? 'add_entry' : '', edits ? 'edit_entry' : '']
			.filter(Boolean)
			.join(' and ');
		parts.push(
			`${writers} write these fields, by these names, in "fields":\n\n${lines.join('\n')}`
		);

		if (guide.startsOffDocuments && adds) {
			parts.push(`A new one is added off their CVs; they turn on the ones they want printed.`);
		}

		if (guide.withheld.length > 0) {
			const tagged = guide.withheld.includes('tags') && tools.includes('tag_entry');
			parts.push(
				`Neither writes ${guide.withheld.map((column) => `"${column}"`).join(' or ')}.` +
					(tagged ? ` "tags" is tag_entry's.` : '')
			);
		}

		data.fields = guide.fields.map(({ name: field, required }) => ({
			name: field,
			required_to_add: required
		}));
		if (guide.hidden && adds) data.add_only = [guide.hidden];
		if (translations.length > 0) data.translations = translations;
		if (guide.withheld.length > 0) data.cannot_write = guide.withheld;

		if (resource.owner.via === 'parent') {
			const field = `${name}.${resource.owner.nameField}`;
			const names = await parentNames(resource, actor);
			parts.push(
				renderParents(PROFILE_RESOURCES[resource.owner.parent], name, field, names, false)
			);
			data.parents = { field, names };
		}
	}

	if (tools.includes('hide_entry') && resource.hideNote) parts.push(resource.hideNote);

	if (tools.includes('show_entry') && guide.hideableChildren) {
		parts.push(`show_entry: anything inside the entry that was hidden on its own stays hidden.`);
	}

	if (tools.includes('reorder_section')) {
		parts.push(`reorder_section: ${reorderScopeNote(name)}`);
	}

	if (tools.includes('delete_entry')) {
		parts.push(`delete_entry: ${deleteScopeNote(name)}`);
	}

	return { text: parts.join('\n\n'), data };
}
