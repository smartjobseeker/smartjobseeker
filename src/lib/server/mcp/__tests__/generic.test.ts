/**
 * Tests for the generic section verbs: which capability a call names, and what
 * it is refused for.
 *
 * The router is all there is to them. Past it a call is the section's own
 * capability, which `call.test.ts` covers under its per-section name, so what
 * is worth pinning here is the part no capability sees: a name the section
 * does not have, which the per-section tool's schema used to stop and nothing
 * else did.
 */
import { describe, expect, it } from 'vitest';
import { CAPABILITIES, type Capability } from '#lib/server/ai-chat/capabilities.ts';
import { HIDEABLE_RESOURCES, PROFILE_RESOURCE_NAMES } from '#lib/server/profile/resources.ts';
import {
	GENERIC_TOOL_NAMES,
	GENERIC_VERBS,
	genericSections,
	genericToolFor,
	genericTools,
	genericToolsForSection,
	OTHER_DELETES,
	routeGeneric
} from '../generic';

const ALL = Object.keys(CAPABILITIES) as Capability[];
const OTHER_DELETES_NAMES = Object.values(OTHER_DELETES).map((other) => other.capability);
const SHARED = { profileId: { type: 'integer' }, rationale: { type: 'string' } };

const route = (tool: (typeof GENERIC_TOOL_NAMES)[number], args: Record<string, unknown>) =>
	routeGeneric(tool, { profile_id: 12, rationale: 'They asked.', ...args }, ALL);

describe('which capabilities the generic verbs stand in for', () => {
	it('is every section verb, the other deletes, and no other capability', () => {
		const folded = ALL.filter((capability) => genericToolFor(capability));
		const expected = [
			...PROFILE_RESOURCE_NAMES.flatMap((name) => [
				`add_${name}`,
				`edit_${name}`,
				`reorder_${name}`,
				`delete_${name}`
			]),
			...HIDEABLE_RESOURCES.flatMap((name) => [`hide_${name}`, `show_${name}`, `tag_${name}`]),
			...OTHER_DELETES_NAMES
		];
		expect(new Set(folded)).toEqual(new Set(expected));
	});

	it('leaves the verbs that are not about a section their own tools', () => {
		// Each begins with a verb the generic tools use, and names no section.
		for (const capability of [
			'edit_profile',
			'edit_job_details',
			'add_application',
			'add_letter',
			'edit_person',
			'rename_resume_version',
			'reorder_side_project_screenshots',
			'add_work_experience_related_link'
		] as Capability[]) {
			expect(CAPABILITIES[capability], capability).toBeDefined();
			expect(genericToolFor(capability), capability).toBeNull();
		}
	});

	it('offers a section only the verbs it has', () => {
		expect(genericToolsForSection('language', ALL)).toEqual([
			'add_entry',
			'edit_entry',
			'reorder_section',
			'delete_entry'
		]);
		expect(genericToolsForSection('skill', ALL)).toEqual(GENERIC_TOOL_NAMES);
		expect(genericSections('hide_entry', ALL)).toEqual(
			PROFILE_RESOURCE_NAMES.filter((name) =>
				(HIDEABLE_RESOURCES as readonly string[]).includes(name)
			)
		);
	});
});

describe('the seven tools', () => {
	const tools = genericTools(ALL, SHARED, 'The versions a tag may name: acme');
	const byName = new Map(tools.map((tool) => [tool.name, tool]));

	it('are one per verb, each naming the sections it takes', () => {
		expect(tools.map((tool) => tool.name)).toEqual(GENERIC_TOOL_NAMES);
		for (const tool of tools) {
			const section = tool.inputSchema.properties.section as { enum: string[] };
			expect(section.enum, tool.name).toEqual([
				...genericSections(tool.name, ALL),
				...(tool.name === 'delete_entry' ? ['person', 'related_link', 'resume_version'] : [])
			]);
			expect(tool.inputSchema.required.slice(0, 2), tool.name).toEqual(['profile_id', 'section']);
			expect(tool.inputSchema.required.at(-1), tool.name).toBe('rationale');
			expect(tool.inputSchema.additionalProperties, tool.name).toBe(false);
		}
	});

	it('say which of them always wait for approval', () => {
		for (const tool of tools) {
			const asks = tool.name !== 'add_entry' && tool.name !== 'edit_entry';
			expect(tool.annotations.title.includes('needs your approval'), tool.name).toBe(asks);
		}
		expect(byName.get('add_entry')!.annotations.destructiveHint).toBe(false);
		expect(byName.get('delete_entry')!.annotations.destructiveHint).toBe(true);
	});

	it('send an agent to the read that says what a section takes', () => {
		for (const name of ['add_entry', 'edit_entry', 'reorder_section', 'delete_entry'] as const) {
			expect(byName.get(name)!.description, name).toContain('read_profile_section');
		}
	});

	it('put the versions a tag may name on the tag verb alone', () => {
		expect(byName.get('tag_entry')!.description).toContain('acme');
		expect(byName.get('hide_entry')!.description).not.toContain('acme');
	});

	it('drop a verb no offered capability is behind', () => {
		const some = ALL.filter((capability) => !capability.startsWith('delete_'));
		expect(genericTools(some, SHARED).map((tool) => tool.name)).not.toContain('delete_entry');
	});
});

describe('routing a call', () => {
	it('names the capability and hands it the arguments it takes', () => {
		expect(
			route('edit_entry', { section: 'skill', entry_id: 4, fields: { 'skill.level': 'expert' } })
		).toEqual({
			capability: 'edit_skill',
			args: { profile_id: 12, rationale: 'They asked.', entry_id: 4, 'skill.level': 'expert' }
		});
	});

	it('routes every section of every verb to a capability that exists', () => {
		for (const tool of GENERIC_TOOL_NAMES) {
			for (const section of genericSections(tool, ALL)) {
				const args =
					tool === 'tag_entry'
						? { tags: [] }
						: tool === 'reorder_section'
							? { order: [1] }
							: tool === 'add_entry' || tool === 'edit_entry'
								? { fields: { [Object.keys(CAPABILITIES[`edit_${section}`].fields)[0]]: 'x' } }
								: {};
				const routed = route(tool, { section, entry_id: 1, ...args });
				expect('error' in routed ? routed.error : null, `${tool} ${section}`).toBeNull();
				if ('capability' in routed) {
					expect(routed.capability).toBe(`${GENERIC_VERBS[tool]}_${section}`);
					expect(CAPABILITIES[routed.capability]).toBeDefined();
				}
			}
		}
	});

	it('reads a short field name as the section’s own', () => {
		const routed = route('add_entry', {
			section: 'language',
			fields: { name: 'Spanish', 'language.proficiency': 'fluent' }
		});
		expect(routed).toMatchObject({
			capability: 'add_language',
			args: { 'language.name': 'Spanish', 'language.proficiency': 'fluent' }
		});
	});

	it('reads a field sent beside "fields", and "fields" sent as its JSON text', () => {
		expect(
			route('edit_entry', { section: 'language', entry_id: 9, 'language.name': 'Dutch' })
		).toMatchObject({ args: { 'language.name': 'Dutch' } });

		expect(
			route('edit_entry', { section: 'language', entry_id: 9, fields: '{"name":"Dutch"}' })
		).toMatchObject({ args: { 'language.name': 'Dutch' } });
	});

	it('refuses a field the section does not have, and names the ones it does', () => {
		// The per-section tool's schema stopped this in the client. Nothing does
		// here, and writing the one field that was recognised would report a
		// change the other half of which never happened.
		const routed = route('edit_entry', {
			section: 'skill',
			entry_id: 4,
			fields: { 'skill.level': 'expert', seniority: 'senior' }
		});
		expect(routed).toHaveProperty('error');
		const { error } = routed as { error: string };
		expect(error).toContain('"seniority"');
		expect(error).toContain('skill.name');
		expect(error).toContain('Nothing was written');
	});

	it('points a tag or a hide sent as a field at the verb that does it', () => {
		const tags = route('edit_entry', { section: 'skill', entry_id: 4, fields: { tags: ['cv'] } });
		expect((tags as { error: string }).error).toContain('tag_entry');

		const hidden = route('edit_entry', { section: 'skill', entry_id: 4, fields: { hidden: true } });
		expect((hidden as { error: string }).error).toContain('hide_entry');

		// An add does take "hidden": it is how an entry is written hidden.
		expect(
			route('add_entry', { section: 'skill', fields: { name: 'Go', hidden: true } })
		).toMatchObject({ args: { 'skill.hidden': true } });
	});

	it('refuses an add or an edit that carries nothing', () => {
		const routed = route('edit_entry', { section: 'skill', entry_id: 4 });
		expect((routed as { error: string }).error).toContain('"fields" is required');
	});

	it('takes the tag list and the order under their short names', () => {
		expect(route('tag_entry', { section: 'skill', entry_id: 4, tags: ['cv'] })).toEqual({
			capability: 'tag_skill',
			args: { profile_id: 12, rationale: 'They asked.', entry_id: 4, 'skill.tags': ['cv'] }
		});
		expect(route('reorder_section', { section: 'language', order: [3, 1, 2] })).toEqual({
			capability: 'reorder_language',
			args: { profile_id: 12, rationale: 'They asked.', 'language.order': [3, 1, 2] }
		});
		// An empty tag list is a change, not a missing argument.
		expect(route('tag_entry', { section: 'skill', entry_id: 4, tags: [] })).toMatchObject({
			args: { 'skill.tags': [] }
		});
		expect(route('tag_entry', { section: 'skill', entry_id: 4 })).toHaveProperty('error');
		expect(route('reorder_section', { section: 'language' })).toHaveProperty('error');
	});

	it('deletes a person, a link and a resume version by their own capabilities', () => {
		expect(route('delete_entry', { section: 'person', entry_id: 7 })).toEqual({
			capability: 'delete_person',
			args: { profile_id: 12, rationale: 'They asked.', person_id: 7 },
			short: { person_id: 'entry_id' }
		});
		// The id under the name its read gave it is read as what it plainly is.
		expect(route('delete_entry', { section: 'related_link', link_id: 3 })).toMatchObject({
			capability: 'delete_related_link',
			args: { link_id: 3 }
		});
		expect(
			route('delete_entry', { section: 'resume_version', entry_id: 5, move_to: 'backend' })
		).toMatchObject({
			capability: 'delete_resume_version',
			args: { version_id: 5, 'resume_version.move_to': 'backend' }
		});
	});

	it('refuses "move_to" for anything but a resume version', () => {
		// Dropped, it would leave an agent telling them their entries moved.
		for (const section of ['skill', 'person', 'related_link']) {
			const routed = route('delete_entry', { section, entry_id: 1, move_to: 'backend' });
			expect((routed as { error: string }).error, section).toContain('"resume_version" only');
		}
	});

	it('reads an empty "move_to" as none, as clients fill in what is optional', () => {
		for (const move_to of [null, '', ' ']) {
			for (const section of ['skill', 'person', 'related_link', 'resume_version']) {
				const routed = route('delete_entry', { section, entry_id: 1, move_to });
				expect(routed, section).toMatchObject({ capability: `delete_${section}` });
				const { args } = routed as { args: Record<string, unknown> };
				expect(Object.keys(args).join(' '), section).not.toContain('move_to');
			}
		}
	});

	it('takes the other kinds on the delete alone', () => {
		const edit = route('edit_entry', { section: 'person', entry_id: 7, fields: { name: 'x' } });
		expect((edit as { error: string }).error).toContain('Unknown section "person"');
		expect(PROFILE_RESOURCE_NAMES.filter((name) => name in OTHER_DELETES)).toEqual([]);
	});

	it('says why a section is not one a verb takes', () => {
		const missing = route('edit_entry', { entry_id: 1, fields: { name: 'x' } });
		expect((missing as { error: string }).error).toContain('"section" is required');

		const unknown = route('edit_entry', { section: 'hobby', entry_id: 1, fields: { name: 'x' } });
		expect((unknown as { error: string }).error).toContain('Unknown section "hobby"');

		const row = route('edit_entry', { section: 'profile', fields: { title: 'x' } });
		expect((row as { error: string }).error).toContain('edit_profile');

		// A section every entry of which prints: there is nothing to hide.
		const hide = route('hide_entry', { section: 'language', entry_id: 9 });
		expect((hide as { error: string }).error).toContain('Nothing filters language');
	});
});
