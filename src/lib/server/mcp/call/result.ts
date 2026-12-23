/**
 * Who is calling, what a tool answers with, and reading its arguments.
 */
import type { ToolListing } from '../tools';
import { getEnv } from '#lib/tools/get-env.ts';
import type { McpReadScope, McpScope } from '../keys';

/**
 * Who is reading: the three fields of a key the read tools use, and nothing
 * else. A `VerifiedMcpKey` satisfies it as it is, and the chat reads with one
 * built per turn (ai-chat/agent/executor.ts), as a `propose` actor and with no
 * key behind it. The read functions below still call it `key`, which on the
 * MCP route it is.
 */
export interface ReadActor {
	profileId: number;
	scope: McpScope;
	readScope: McpReadScope;
	/**
	 * How much of a long text one read returns, for the three reads that slice
	 * (read_text, read_activity_entry, read_document). The server's own size
	 * (60,000) when unset. The chat reads 6,000 at a time: a slice sits in the
	 * turn's context and is paid for again on every round after it.
	 */
	sliceChars?: number;
	/**
	 * How this reader's change tools are listed, where it has a list. Set on the
	 * MCP route only: with `generic` a read names the generic verbs and
	 * `read_profile_section` says how its section is changed (section-guide.ts).
	 * The chat leaves it unset. Its tools are one per capability with the fields
	 * in the schema, so that guide would be context spent on what it already has.
	 */
	listing?: ToolListing;
}

/** What a tool call answers with. `isError` is the protocol's, not an exception. */
export interface ToolResult {
	content: { type: 'text'; text: string }[];
	structuredContent?: Record<string, unknown>;
	isError?: boolean;
}

export function ok(text: string, structured?: Record<string, unknown>): ToolResult {
	return { content: [{ type: 'text', text }], structuredContent: structured };
}

export function fail(text: string): ToolResult {
	// A tool-level error rather than a JSON-RPC one: the call was well-formed and
	// the server is fine, so the model is the one that needs to read this and
	// change what it does. A protocol error would be handled by the client and
	// might never reach it.
	return { content: [{ type: 'text', text }], isError: true };
}

export type Args = Record<string, unknown>;

export function argInt(args: Args, name: string): number | null {
	const value = args[name];
	if (typeof value === 'number' && Number.isInteger(value)) return value;
	if (typeof value === 'string' && /^\d+$/.test(value)) return Number.parseInt(value, 10);
	return null;
}

/** An absolute address for a picture, which an agent can fetch to look at it. */
export function absoluteUrl(path: string): string {
	return `${getEnv('SJS_APP_URL_HOST', 'http://localhost:5173').replace(/\/$/, '')}${path}`;
}
