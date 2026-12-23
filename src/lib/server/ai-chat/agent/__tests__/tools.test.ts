/**
 * The turn's tool set (planning/ASSISTANT-AGENT.md § One registry, two
 * clients): the MCP registry's own tools, bound by the chat with the profile
 * id out of every schema and the server's slice size replaced by the chat's.
 * The registry is real; the three reads a tool list makes are stubbed as in
 * mcp/tools.test.ts.
 */
import { describe, expect, it, vi } from 'vitest';

vi.mock('#lib/server/profile/write.ts', async (importOriginal) => ({
	...(await importOriginal<typeof import('#lib/server/profile/write.ts')>()),
	parentNames: () => Promise.resolve(['Backend (Python / Django)'])
}));
vi.mock('#lib/server/profile/section-translations.ts', async (importOriginal) => ({
	...(await importOriginal<typeof import('#lib/server/profile/section-translations.ts')>()),
	translatedLocales: () => Promise.resolve(['nl'])
}));
vi.mock('#lib/server/ai-chat/tag-capabilities.ts', async (importOriginal) => ({
	...(await importOriginal<typeof import('#lib/server/ai-chat/tag-capabilities.ts')>()),
	libraryVersions: () => Promise.resolve(['acme'])
}));

import {
	CHAT_HELD_BACK_READS,
	chatReadTools,
	READ_TOOLS,
	toolsFor,
	withoutProfileId,
	writeToolsFor
} from '#lib/server/mcp/tools.ts';
import { CAPABILITIES, type Capability } from '#lib/server/ai-chat/capabilities.ts';
import {
	agentAdmission,
	CHAT_SLICE_CHARS,
	chatToolSet,
	TOOL_DEFINITIONS_BUDGET_CHARS,
	toolDefinition
} from '../tools';

const actor = { profileId: 12, isStaff: false };
const live = (capability: string, id: number, label: string) => ({
	capability: capability as never,
	targets: [{ id, label }],
	current: null
});

describe("the chat's read tools", () => {
	const reads = chatReadTools(CHAT_SLICE_CHARS);
	const required = (name: string) =>
		reads.find((tool) => tool.name === name)!.inputSchema.required ?? [];

	it('are twelve of the sixteen, with the four the chat does not need held back', () => {
		expect(reads.map((tool) => tool.name)).toEqual(
			READ_TOOLS.filter((name) => !(CHAT_HELD_BACK_READS as readonly string[]).includes(name))
		);
		expect(reads).toHaveLength(12);
	});

	it('take no profile_id, since the executor acts for one profile', () => {
		for (const tool of reads) {
			expect(tool.inputSchema.properties, tool.name).not.toHaveProperty('profile_id');
			expect(tool.inputSchema.required ?? [], tool.name).not.toContain('profile_id');
		}
		// The rest of the schema is as the server declares it.
		expect(required('read_activity_entry')).toEqual(['application_id', 'entry_id']);
		expect(required('read_job')).toEqual(['job_id']);
	});

	it("say the chat's slice where the server's size was", () => {
		for (const name of ['read_text', 'read_activity_entry', 'read_document']) {
			const description = reads.find((tool) => tool.name === name)!.description;
			expect(description, name).toContain('6,000');
			expect(description, name).not.toMatch(/60,?000/);
		}
	});

	it("leaves the server's own list as it was", async () => {
		for (const tool of await toolsFor('read')) {
			// All but the one that exists to say which profile the key is bound to.
			// And the guide, which is about the app and the same for every profile.
			if (tool.name === 'list_profile_sections' || tool.name === 'read_guide') continue;
			expect(tool.inputSchema.properties, tool.name).toHaveProperty('profile_id');
		}
		expect((await toolsFor('read')).map((tool) => tool.name)).toEqual([...READ_TOOLS]);
	});
});

describe("the turn's tool set", () => {
	it('adds one write tool per live capability, naming the row by its id and no profile', async () => {
		const set = await chatToolSet(
			[live('edit_language', 9, 'Dutch'), live('edit_job_details', 100, 'Data Engineer')],
			actor
		);

		expect(set.reads).toHaveLength(12);
		expect(set.writes).toEqual(['edit_language', 'edit_job_details']);
		expect(set.definitions.map((d) => d.name)).toEqual([...set.reads, ...set.writes]);

		const language = set.definitions.find((d) => d.name === 'edit_language')!;
		const properties = language.parameters.properties as Record<string, unknown>;
		expect(properties).toHaveProperty('entry_id');
		expect(properties).toHaveProperty('language.name');
		expect(properties).toHaveProperty('rationale');
		expect(properties).not.toHaveProperty('profile_id');
		expect(language.parameters.required).toEqual(expect.arrayContaining(['entry_id', 'rationale']));
		expect(language.parameters.required).not.toContain('profile_id');
		// The contract travels in the description, as it does over MCP.
		expect(language.description).toContain('Correct');

		const job = set.definitions.find((d) => d.name === 'edit_job_details')!;
		expect(job.parameters.required).toEqual(expect.arrayContaining(['job_id', 'rationale']));
	});

	it('is in the shape the provider layer binds', async () => {
		const set = await chatToolSet([live('edit_language', 9, 'Dutch')], actor);
		for (const definition of set.definitions) {
			expect(typeof definition.name).toBe('string');
			expect(typeof definition.description).toBe('string');
			expect(definition.parameters.type).toBe('object');
			expect(definition.parameters.additionalProperties).toBe(false);
		}
	});

	it('withholds read_profile_section on an anonymous turn', async () => {
		const set = await chatToolSet([], actor, { anonymous: true });
		expect(set.reads).toHaveLength(11);
		expect(set.reads).not.toContain('read_profile_section');
		expect(set.writes).toEqual([]);
	});

	it('points no edit at a tag tool the chat does not bind', async () => {
		// Over MCP an edit names its section's tag verb. The chat binds none, and
		// sent every edit to a tool it did not have.
		const set = await chatToolSet(
			[live('edit_work_experience_achievement', 3, 'Shipped it')],
			actor
		);
		expect(
			set.definitions.find((d) => d.name === 'edit_work_experience_achievement')!.description
		).not.toContain('tag_');
	});

	it('binds nothing a page did not make live', async () => {
		const set = await chatToolSet([], actor);
		expect(set.definitions.map((d) => d.name)).toEqual(set.reads);
	});
});

describe('agentAdmission', () => {
	it('sizes a set as exactly what chatToolSet sends for it', async () => {
		const admission = agentAdmission(actor);
		const size = await admission.sizer([
			'edit_language',
			'edit_work_experience_achievement',
			'edit_job_details'
		]);
		const set = [
			live('edit_language', 9, 'Dutch'),
			live('edit_work_experience_achievement', 3, 'Shipped it')
		];
		expect(size(set)).toBe(JSON.stringify((await chatToolSet(set, actor)).definitions).length);
		expect(size([])).toBe(JSON.stringify((await chatToolSet([], actor)).definitions).length);
		expect(admission.budgetChars).toBe(TOOL_DEFINITIONS_BUDGET_CHARS);
	});

	it('refuses to size a capability it was not given as a candidate', async () => {
		const size = await agentAdmission(actor).sizer(['edit_language']);
		expect(() => size([live('edit_job_details', 100, 'Data Engineer')])).toThrow(/not a candidate/);
	});
});

/**
 * The ratchets the prose block's two re-base to, on the JSON the provider is
 * sent (planning/ASSISTANT-AGENT.md § The prompt). Measured 2026-10-17: the
 * eleven reads 13,746 chars, twelve with read_guide 12,977 on 2026-12-23; the heaviest write tool, with no parents block,
 * add_activity_record. A contract that grows shows up here first.
 */
describe('the tool definitions, as JSON', () => {
	const READ_TOOLS_CHARS = 14_000;
	const PER_WRITE_TOOL_CHARS = 5_700;

	it('keep the twelve reads under their budget', () => {
		const json = JSON.stringify(chatReadTools(CHAT_SLICE_CHARS).map(toolDefinition));
		expect(json.length).toBeLessThanOrEqual(READ_TOOLS_CHARS);
	});

	it('keep every write tool under the per-capability cap', async () => {
		for (const capability of Object.keys(CAPABILITIES) as Capability[]) {
			const [tool] = await writeToolsFor([capability]);
			const json = JSON.stringify(toolDefinition(withoutProfileId(tool)));
			expect(json.length, capability).toBeLessThanOrEqual(PER_WRITE_TOOL_CHARS);
		}
	});
});

describe('the types a provider is sent', () => {
	it('names one type per property, though the server offers null', async () => {
		// Gemini's binding sends these as `parameters`, whose `type` takes one
		// value: a ["string", "null"] there fails the turn.
		for (const capability of Object.keys(CAPABILITIES) as Capability[]) {
			const [tool] = await writeToolsFor([capability]);
			const { properties } = toolDefinition(withoutProfileId(tool)).parameters as {
				properties: Record<string, { type?: unknown }>;
			};
			for (const [name, property] of Object.entries(properties)) {
				expect(Array.isArray(property.type), `${capability} ${name}`).toBe(false);
			}
		}
	});
});

describe('withoutProfileId', () => {
	it('leaves a tool without one as it is', () => {
		const tool = {
			name: 'x',
			description: 'x',
			inputSchema: { type: 'object', properties: { a: { type: 'string' } }, required: ['a'] },
			annotations: {
				title: 'x',
				readOnlyHint: true,
				destructiveHint: false,
				idempotentHint: true,
				openWorldHint: false
			}
		};
		expect(withoutProfileId(tool)).toEqual(tool);
	});
});

describe('the version tool of the open text', () => {
	it('is the chat’s own wording, and is measured as such', async () => {
		const open = [live('add_letter_version', 3, 'Cover letter')];
		const { definitions } = await chatToolSet(open as never, actor);
		const tool = definitions.find((d) => d.name === 'add_letter_version')!;
		expect(tool.description).toContain('open on this page');
		expect(tool.description).not.toContain('latest_is_current');
		expect(JSON.stringify(tool.parameters)).not.toContain('letter_note');

		const size = await agentAdmission(actor).sizer(['add_letter_version']);
		expect(size(open as never)).toBeGreaterThan(0);
	});
});
