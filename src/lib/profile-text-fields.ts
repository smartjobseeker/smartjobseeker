/**
 * Every translatable text field in a loaded profile tree, visited in document
 * order.
 *
 * Three things need the same answer to "which fields of this profile are
 * prose, and where are they": the translation overlay
 * (server/profile/translations.ts), the alternative-wording overlay
 * (server/profile/field-variants.ts) and the wording pickers, which also need
 * to say which row a field is on ("Position · Acme Corp"). Each used to walk
 * the tree by hand, and the wording one knew only the profile and its roles.
 *
 * The fields are `TRANSLATABLE_FIELDS`; this file knows only where each kind
 * of row sits in the tree (`PROFILE_INCLUDE` in server/profile/default.ts) and
 * what to call it.
 *
 * Client-safe: pure, no DB.
 */

import { fieldsForEntity } from '#lib/resume-translations.ts';

/** A row of a loaded profile tree, addressed by field name. */
export interface TextNode {
	id?: number | string;
	[field: string]: unknown;
}

/** One translatable field of one row. */
export interface TextFieldSite {
	/** As `profile_translations.entity_type` names it. */
	entity: string;
	/** The row's id; the profile's own for a field of the profile. */
	id: number | string;
	field: string;
	/** The row itself, to read or overwrite `row[field]`. */
	row: TextNode;
	/**
	 * What the row is, outermost first: a role's name, then an achievement's
	 * opening words. Empty for a field of the profile.
	 */
	context: string[];
}

interface Branch {
	/** The key under the parent row that holds these rows. */
	key: string;
	entity: string;
	/** How the row is named where a field has to say which row it is on. */
	title: (row: TextNode) => string;
	children?: Branch[];
}

function text(value: unknown): string {
	return typeof value === 'string' ? value.trim() : '';
}

/** The first words of a sentence, for naming a row that has no name. */
function opening(value: unknown, chars = 48): string {
	const flat = text(value).replace(/\s+/g, ' ');
	if (flat.length <= chars) return flat;
	const cut = flat.slice(0, chars + 1);
	const space = cut.lastIndexOf(' ');
	return `${(space > 0 ? cut.slice(0, space) : flat.slice(0, chars)).trimEnd()}…`;
}

const TREE: Branch[] = [
	{
		key: 'work_experiences',
		entity: 'work_experience',
		title: (r) => text(r.name),
		children: [
			{
				key: 'work_experience_achievements',
				entity: 'work_experience_achievement',
				title: (r) => opening(r.description)
			},
			{
				key: 'work_experience_projects',
				entity: 'work_experience_project',
				title: (r) => text(r.name)
			}
		]
	},
	{ key: 'tech_skill_categories', entity: 'tech_skill_category', title: (r) => text(r.name) },
	{ key: 'educations', entity: 'education', title: (r) => text(r.institution) },
	{
		key: 'side_projects',
		entity: 'side_project',
		title: (r) => text(r.name),
		children: [
			{
				key: 'side_project_achievements',
				entity: 'side_project_achievement',
				title: (r) => opening(r.description)
			}
		]
	},
	{ key: 'references', entity: 'reference', title: (r) => text(r.author) },
	{ key: 'languages', entity: 'language', title: (r) => text(r.name) },
	{ key: 'field_variants', entity: 'profile_field_variant', title: (r) => text(r.label) }
];

function rowsAt(node: TextNode, key: string): TextNode[] {
	const value = node[key];
	return Array.isArray(value)
		? (value as TextNode[]).filter((r) => r && typeof r === 'object')
		: [];
}

function hasId(row: TextNode): row is TextNode & { id: number | string } {
	return typeof row.id === 'number' || typeof row.id === 'string';
}

function visitRows(
	parent: TextNode,
	branches: Branch[],
	context: string[],
	visit: (site: TextFieldSite) => void
): void {
	for (const branch of branches) {
		const fields = fieldsForEntity(branch.entity);
		for (const row of rowsAt(parent, branch.key)) {
			if (!hasId(row)) continue;
			const here = [...context, branch.title(row)].filter(Boolean);
			for (const f of fields) {
				visit({ entity: branch.entity, id: row.id, field: f.field, row, context: here });
			}
			if (branch.children) visitRows(row, branch.children, here, visit);
		}
	}
}

/**
 * Call `visit` for every translatable field of every row in the tree, the
 * profile's own first. A row without an id is skipped: every overlay is keyed
 * on one. Fields are visited whether or not they hold text.
 */
export function forEachTextField(
	profile: TextNode | null | undefined,
	visit: (site: TextFieldSite) => void
): void {
	if (!profile || !hasId(profile)) return;
	for (const f of fieldsForEntity('profile')) {
		visit({ entity: 'profile', id: profile.id, field: f.field, row: profile, context: [] });
	}
	visitRows(profile, TREE, [], visit);
}
