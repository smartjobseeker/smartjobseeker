/**
 * The turn's tool set: the chat as a second client of the MCP tool registry
 * (planning/ASSISTANT-AGENT.md § One registry, two clients).
 *
 * Twelve of the MCP server's read tools, and one of its write tools per
 * capability live on the page, which is the same set the capabilities block
 * rendered as prose until now, from the same `resolveChatContext`. Every
 * schema loses `profile_id`: the executor acts for one profile and supplies
 * it, so the model has no id to get wrong. The definitions are the tool's
 * name, its description with the contract in it, and its JSON Schema, in the
 * shape the provider layer binds (llm/langchain.ts ToolDefinition).
 */
import type { ToolDefinition } from '#lib/server/llm/index.ts';
import type {
	Capability,
	CapabilityActor,
	LiveCapability
} from '#lib/server/ai-chat/capabilities.ts';
import type { AdmissionMeasure } from '#lib/server/ai-chat/chat-context.ts';
import { openTextTool } from '#lib/server/ai-chat/open-text.ts';
import {
	isTextCapability,
	kindForTextCapability
} from '#lib/server/ai-chat/text-version-capabilities.ts';
import {
	chatReadTools,
	withoutProfileId,
	writeToolsFor,
	type McpTool
} from '#lib/server/mcp/tools.ts';

/**
 * How much of a long text one read returns to the chat. The server reads
 * 60,000 at a time for a client with a context of its own; a slice here sits
 * in the turn's context and is paid for again on every round after it.
 */
export const CHAT_SLICE_CHARS = 6000;

/**
 * What a page's tool definitions may come to, as the JSON the provider is
 * sent: the budget the prose block's 24,000 chars re-base to, recorded on
 * every turn (capabilityRecord.chars) and measured per page by
 * scripts/measure-capability-budget.ts. Measured 2026-10-17 on one profile:
 * 28,812 on an application page with 18 tools, 21,294 to 25,685 on a job
 * page, and 39,569 on the busiest role page, where every parent-owned
 * tool (an achievement, a technology, a project under a role) repeats the
 * list of roles its parent field may name, which the prose block printed
 * once.
 *
 * 41,500 since 2026-10-24, when a project's own role took that page from
 * 39,745 to 40,967. The field's note is the smaller part of that: a column
 * that prints in other languages also gets a property per language the
 * profile translates into, on every tool that writes it.
 *
 * A cap since 2026-12-14 (`agentAdmission`), where it had only been recorded:
 * admission measured the prose block it no longer sent. Held at 41,500,
 * because at that size it admits about what the prose block did. Measured on
 * one profile's nine roles: every role page keeps the role, its achievements
 * and one or two of its other three sections, as before (a role's whole page
 * is 58,832 as tools), and every other profile page keeps all it declares,
 * the largest at 29,515.
 *
 * 42,500 since 2026-12-23, when `read_guide` joined the reads at 969: raised
 * by what every page now carries, so no page gives up a section for it.
 */
export const TOOL_DEFINITIONS_BUDGET_CHARS = 42_500;

export interface ChatTools {
	definitions: ToolDefinition[];
	/** The read tools bound, by name. */
	reads: string[];
	/** The capabilities bound as write tools, in the order they were live. */
	writes: string[];
}

/**
 * An MCP tool as the provider layer binds it.
 *
 * With each property's type narrowed to one. The server's schemas say a field
 * may be null (`["string", "null"]`), because that is how a client clears one.
 * Gemini's binding sends the schema as its `parameters`, whose `type` takes a
 * single value, so the list would fail every turn it is bound to. The chat
 * does not need it: its writes go through `pickCapabilityFields`, which reads
 * a blank as a clear, and the narrower schema is also what the tool budget
 * above was measured on.
 */
export function toolDefinition(tool: McpTool): ToolDefinition {
	const schema = tool.inputSchema as unknown as Record<string, unknown>;
	const properties = schema.properties as Record<string, Record<string, unknown>> | undefined;
	return {
		name: tool.name,
		description: tool.description,
		parameters: properties
			? {
					...schema,
					properties: Object.fromEntries(
						Object.entries(properties).map(([name, property]) => [name, singleType(property)])
					)
				}
			: schema
	};
}

function singleType(property: Record<string, unknown>): Record<string, unknown> {
	if (!Array.isArray(property.type)) return property;
	return { ...property, type: property.type.find((type) => type !== 'null') };
}

/** A write tool as the chat binds it: the MCP tool, or the open text's own (open-text.ts). */
function chatWriteTool(tool: McpTool): ToolDefinition {
	if (isTextCapability(tool.name)) {
		const kind = kindForTextCapability(tool.name);
		if (kind === 'letter' || kind === 'question') return openTextTool(tool.name, kind);
	}
	return toolDefinition(withoutProfileId(tool));
}

/**
 * The tool set for one turn.
 *
 * `anonymous`: the turn is about an application whose employer reads it
 * without the applicant's name, and the profile the model was given has had
 * the identity taken out. `read_profile_section` would put it back, so it is
 * not offered; the executor scrubs what the other reads return.
 */
export async function chatToolSet(
	live: LiveCapability[],
	actor: CapabilityActor,
	options: { sliceChars?: number; anonymous?: boolean } = {}
): Promise<ChatTools> {
	const reads = chatReadTools(options.sliceChars ?? CHAT_SLICE_CHARS).filter(
		(tool) => !(options.anonymous && tool.name === 'read_profile_section')
	);
	const capabilities = live.map((c) => c.capability);
	const writes = await writeToolsFor(capabilities, {
		profileId: actor.profileId,
		isStaff: actor.isStaff
	});
	return {
		definitions: [...reads.map(toolDefinition), ...writes.map(chatWriteTool)],
		reads: reads.map((tool) => tool.name),
		writes: capabilities
	};
}

/**
 * Admission for a turn that is sent tools: candidates sized as the
 * definitions `chatToolSet` would bind, against TOOL_DEFINITIONS_BUDGET_CHARS.
 *
 * The prose block is what admission measured before, and the agent is never
 * sent it. The two disagree most where it matters: on one role page the prose
 * came to 32,451 characters and the tools to 61,372, so a page could admit a
 * section whose tools did not fit, or drop one whose tools did.
 *
 * Every write tool is built once, for every candidate, before any is admitted:
 * a tool reads its parents and the profile's languages, and admission tries
 * each group in turn. A tool's definition depends on its capability and the
 * profile, so the size of a set is the size of its members. The one exception
 * only ever overcounts: an edit names its section's tag verb when that verb is
 * offered too, and the chat offers none. Sized with every read, the anonymous
 * turn's one missing read included: a turn is never admitted more than fits.
 */
export function agentAdmission(actor: CapabilityActor): AdmissionMeasure {
	return {
		budgetChars: TOOL_DEFINITIONS_BUDGET_CHARS,
		async sizer(candidates: Capability[]) {
			const reads = chatReadTools(CHAT_SLICE_CHARS).map(toolDefinition);
			const writes = await writeToolsFor([...new Set(candidates)], {
				profileId: actor.profileId,
				isStaff: actor.isStaff
			});
			const byName = new Map(writes.map((tool) => [tool.name, chatWriteTool(tool)]));
			return (live: LiveCapability[]) =>
				JSON.stringify([
					...reads,
					...live.map((c) => {
						const definition = byName.get(c.capability);
						if (!definition) throw new Error(`${c.capability} was not a candidate`);
						return definition;
					})
				]).length;
		}
	};
}
