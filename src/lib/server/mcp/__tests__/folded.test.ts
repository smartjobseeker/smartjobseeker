/**
 * Tests for the verbs folded over the kinds of text, project and entry: which
 * capabilities each stands in for, what its description is made of, and which
 * capability a call names.
 *
 * Past the router a call is the kind's own capability, which `call.test.ts`
 * covers under its own name. What is worth pinning here is what the fold
 * assumes: that a family's members still say the same thing, since the one
 * description is derived from theirs.
 */
import { describe, expect, it } from 'vitest';
import { CAPABILITIES, type Capability } from '#lib/server/ai-chat/capabilities.ts';
import { TEXT_KIND_NAMES } from '#lib/server/texts/profile-texts.ts';
import {
	FOLDED_TOOL_NAMES,
	foldedMembers,
	foldedToolFor,
	foldTools,
	namingFolded,
	routeFolded,
	type FoldedTool
} from '../folded';
import { GENERIC_TOOL_NAMES } from '../generic';
import { MCP_CAPABILITIES, writeToolsFor } from '../tools';

const ALL = Object.keys(CAPABILITIES) as Capability[];

const route = (tool: FoldedTool, args: Record<string, unknown>) =>
	routeFolded(tool, { profile_id: 12, rationale: 'They asked.', ...args }, ALL);

const folded = async () => {
	const tools = foldTools(await writeToolsFor(MCP_CAPABILITIES), MCP_CAPABILITIES);
	return new Map(tools.map((tool) => [tool.name, tool]));
};

describe('which capabilities the folded verbs stand in for', () => {
	it('is the verbs that differ only by kind, and no other capability', () => {
		const members = ALL.filter((capability) => foldedToolFor(capability)).sort();
		const expected = [
			...TEXT_KIND_NAMES.flatMap((kind) => [`add_${kind}_version`, `use_${kind}_version`]),
			...['side_project', 'work_experience_project'].flatMap((section) => [
				`add_${section}_screenshot`,
				`remove_${section}_screenshot`,
				`reorder_${section}_screenshots`,
				`set_${section}_logo`
			]),
			'add_work_experience_related_link',
			'add_work_experience_project_related_link',
			'add_side_project_related_link'
		].sort();

		expect(members).toEqual(expected);
	});

	it('stands in for capabilities that exist', () => {
		for (const tool of FOLDED_TOOL_NAMES) {
			const members = foldedMembers(tool, ALL);
			expect(members.length, tool).toBeGreaterThan(1);
			for (const member of members) expect(CAPABILITIES[member], member).toBeDefined();
		}
	});

	it('takes no name a capability or a section verb has', () => {
		for (const tool of FOLDED_TOOL_NAMES) {
			expect(ALL as string[], tool).not.toContain(tool);
			expect(GENERIC_TOOL_NAMES as string[], tool).not.toContain(tool);
		}
	});
});

describe('the folded tools', () => {
	it('replace their members, where the first of them stood', async () => {
		const before = (await writeToolsFor(MCP_CAPABILITIES)).map((tool) => tool.name);
		const after = foldTools(await writeToolsFor(MCP_CAPABILITIES), MCP_CAPABILITIES).map(
			(tool) => tool.name
		);

		for (const tool of FOLDED_TOOL_NAMES) expect(after, tool).toContain(tool);
		for (const name of after) {
			if (!FOLDED_TOOL_NAMES.includes(name as FoldedTool)) expect(before).toContain(name);
		}
		expect(after.indexOf('add_text_version')).toBe(before.indexOf('add_letter_version'));
		expect(after.length).toBe(before.length - 21 + FOLDED_TOOL_NAMES.length);
	});

	it('say once what every member says alike', async () => {
		// The fold is only sound while a family's members differ by noun and field
		// prefix and nothing else. A contract that grows a paragraph for one kind
		// shows up here as a "What each ... is" block nobody decided on.
		const tools = await folded();
		for (const tool of FOLDED_TOOL_NAMES) {
			const blocks = tools.get(tool)!.description.split('What each ').length - 1;
			// A version says what each kind of text is, since that is what differs.
			expect(blocks, tool).toBe(tool === 'add_text_version' ? 1 : 0);
			expect(tools.get(tool)!.description, tool).not.toMatch(/^By (kind|section):/);
		}
	});

	it('say what each kind of text is, on the tool that writes one', async () => {
		const { description } = (await folded()).get('add_text_version')!;
		for (const kind of TEXT_KIND_NAMES) expect(description, kind).toContain(`- "${kind}": `);
		// The story's headings are the one thing only that kind needs.
		expect(description).toContain('## Situation');
		// And the shared rules once, in the fold's own words.
		expect(description.split('COMPLETE new text').length - 1).toBe(1);
		expect(description).toContain('**This adds a version and removes none.**');
	});

	it('name no member, no member field and no long noun', async () => {
		const tools = await folded();
		for (const tool of FOLDED_TOOL_NAMES) {
			const { description, annotations } = tools.get(tool)!;
			for (const member of foldedMembers(tool, ALL)) {
				expect(description, member).not.toMatch(new RegExp(`\\b${member}\\b`));
				for (const field of Object.keys(CAPABILITIES[member].fields)) {
					expect(description, field).not.toContain(field);
				}
			}
			expect(annotations.title, tool).not.toMatch(/side project|role project|work experience/);
			expect(description, tool).not.toMatch(/\ba (entry|answer)\b/);
		}
	});

	it('take the kind, the id and the fields by their short names', async () => {
		const tools = await folded();
		const schemaOf = (tool: FoldedTool) => tools.get(tool)!.inputSchema.properties ?? {};
		const properties = (tool: FoldedTool) => Object.keys(schemaOf(tool));

		expect(properties('add_text_version')).toEqual([
			'profile_id',
			'kind',
			'text_id',
			'content',
			'note',
			'rationale'
		]);
		expect(tools.get('add_text_version')!.inputSchema.required).toEqual([
			'profile_id',
			'kind',
			'text_id',
			'content',
			'rationale'
		]);
		expect(properties('use_text_version')).toContain('version_id');
		expect(properties('add_screenshot')).toEqual([
			'profile_id',
			'section',
			'entry_id',
			'media_id',
			'rationale'
		]);
		expect(properties('remove_screenshot')).toContain('image_id');
		expect(properties('reorder_screenshots')).toContain('order');
		expect(properties('add_related_link')).toEqual([
			'profile_id',
			'section',
			'entry_id',
			'url',
			'note',
			'rationale'
		]);
		// A logo is cleared with null, so the schema must not require one.
		expect(tools.get('set_logo')!.inputSchema.required).not.toContain('media_id');
		expect(schemaOf('set_logo').media_id).toEqual({
			type: ['integer', 'null']
		});

		for (const tool of FOLDED_TOOL_NAMES) {
			const schema = tools.get(tool)!.inputSchema;
			expect(schema.additionalProperties, tool).toBe(false);
			const selector = (schemaOf(tool).kind ?? schemaOf(tool).section) as { enum: string[] };
			expect(selector.enum.length, tool).toBe(foldedMembers(tool, ALL).length);
		}
	});

	it('keep what their members promise about asking', async () => {
		const tools = await folded();
		const asks = (tool: FoldedTool) => tools.get(tool)!.annotations.title;

		expect(asks('use_text_version')).toBe('Use a version as the text (needs your approval)');
		expect(asks('remove_screenshot')).toContain('needs your approval');
		expect(asks('reorder_screenshots')).toContain('needs your approval');
		expect(asks('add_text_version')).toBe('Write a new version of a text');
		expect(asks('add_related_link')).toBe('Add a related link to this entry');
		expect(tools.get('add_text_version')!.annotations.destructiveHint).toBe(false);
		expect(tools.get('use_text_version')!.annotations.destructiveHint).toBe(true);
	});
});

describe('text that names a per-kind tool', () => {
	it('names the folded tool, and keeps the kind beside it', () => {
		expect(namingFolded('Write it with add_letter_version afterwards.')).toBe(
			'Write it with add_text_version (kind "letter") afterwards.'
		);
		expect(namingFolded('To take them off, use delete_person.')).toBe(
			'To take them off, use delete_entry (section "person").'
		);
		expect(namingFolded('Call request_jobs_upload first.')).toBe(
			'Call request_upload (kind "jobs") first.'
		);
		expect(namingFolded('add_work_experience_project_related_link adds one')).toBe(
			'add_related_link (section "work_experience_project") adds one'
		);
	});

	it('names the family by its one tool', () => {
		expect(namingFolded('use_<kind>_version takes it')).toBe('use_text_version takes it');
		expect(namingFolded('remove_<project>_screenshot and reorder_<project>_screenshots')).toBe(
			'remove_screenshot and reorder_screenshots'
		);
	});

	it('says a tool once where every kind of it was listed', () => {
		expect(
			namingFolded(
				'pass that to add_side_project_screenshot or add_work_experience_project_screenshot, ' +
					'or to set_side_project_logo or set_work_experience_project_logo.'
			)
		).toBe('pass that to add_screenshot, or to set_logo.');
	});

	it('leaves every other name alone', () => {
		const text = 'edit_related_link, add_letter, add_resume_version and list_texts';
		expect(namingFolded(text)).toBe(text);
	});
});

describe('routing a folded call', () => {
	it('names the kind’s capability and its own field names', () => {
		expect(
			route('add_text_version', { kind: 'story', text_id: 4, content: 'Text.', note: 'Why.' })
		).toMatchObject({
			capability: 'add_story_version',
			args: {
				profile_id: 12,
				text_id: 4,
				story_content: 'Text.',
				story_note: 'Why.',
				rationale: 'They asked.'
			}
		});
		expect(route('use_text_version', { kind: 'post', text_id: 4, version_id: 9 })).toMatchObject({
			capability: 'use_post_version',
			args: { text_id: 4, post_version_id: 9 }
		});
		expect(
			route('add_screenshot', { section: 'side_project', entry_id: 2, media_id: 31 })
		).toMatchObject({
			capability: 'add_side_project_screenshot',
			args: { entry_id: 2, 'side_project.screenshot_media_id': 31 }
		});
		expect(
			route('add_related_link', {
				section: 'work_experience_project',
				entry_id: 2,
				url: 'example.org'
			})
		).toMatchObject({
			capability: 'add_work_experience_project_related_link',
			args: { 'work_experience_project.link_url': 'example.org' }
		});
	});

	it('takes the capability’s own field name too', () => {
		expect(
			route('add_text_version', { kind: 'letter', text_id: 3, letter_content: 'Text.' })
		).toMatchObject({ capability: 'add_letter_version', args: { letter_content: 'Text.' } });
	});

	it('reads a kind by the word its contract uses', () => {
		// The question's text is called an answer everywhere an agent reads about it.
		expect(route('add_text_version', { kind: 'answer', text_id: 3, content: 'x' })).toMatchObject({
			capability: 'add_question_version'
		});
		expect(
			route('add_text_version', { kind: 'cheat sheet', text_id: 3, content: 'x' })
		).toMatchObject({ capability: 'add_cheat_sheet_version' });
	});

	it('clears a logo with null', () => {
		expect(
			route('set_logo', { section: 'side_project', entry_id: 2, media_id: null })
		).toMatchObject({
			capability: 'set_side_project_logo',
			args: { 'side_project.logo_media_id': null }
		});
	});

	it('reads an order sent as its JSON text', () => {
		expect(
			route('reorder_screenshots', { section: 'side_project', entry_id: 2, order: '["b","a"]' })
		).toMatchObject({ args: { 'side_project.screenshot_order': ['b', 'a'] } });
	});

	it('leaves a text that begins with a bracket as the text it is', () => {
		expect(
			route('add_text_version', { kind: 'post', text_id: 3, content: '["quoted"]' })
		).toMatchObject({ args: { post_content: '["quoted"]' } });
	});

	it('refuses a kind it does not take, naming the ones it does', () => {
		const missing = route('add_text_version', { text_id: 3, content: 'x' });
		expect(missing).toMatchObject({ error: expect.stringContaining('"kind" is required') });

		const unknown = route('add_screenshot', { section: 'skill', entry_id: 2, media_id: 1 });
		expect(unknown).toMatchObject({
			error: expect.stringContaining('side_project, work_experience_project')
		});
	});

	it('refuses an argument the tool does not have, rather than dropping it', () => {
		const result = route('add_related_link', {
			section: 'side_project',
			entry_id: 2,
			url: 'example.org',
			title: 'Launch post'
		});
		expect(result).toMatchObject({ error: expect.stringContaining('"title"') });
		expect(result).toMatchObject({ error: expect.stringContaining('"url", "note"') });
	});

	it('refuses a call without the field the capability requires', () => {
		expect(route('add_text_version', { kind: 'letter', text_id: 3, note: 'Why.' })).toMatchObject({
			error: expect.stringContaining('"content" is required')
		});
		expect(route('set_logo', { section: 'side_project', entry_id: 2 })).toMatchObject({
			error: expect.stringContaining('"media_id" is required')
		});
	});

	it('words a result for the call that was made', () => {
		const routed = route('add_text_version', { kind: 'letter', text_id: 3, content: 'x' });
		if ('error' in routed) throw new Error(routed.error);

		expect(routed.say('The version has no text — "letter_content" is required.')).toBe(
			'The version has no text — "content" is required.'
		);
		expect(routed.say('Write one with add_letter_version first.')).toBe(
			'Write one with add_text_version (kind "letter") first.'
		);
		expect(routed.short).toEqual({ letter_content: 'content', letter_note: 'note' });
	});
});
