/**
 * The shape of a tool, and the arguments every tool shares.
 */
import type { ToolAnnotations } from '../tiers';

/**
 * How the profile's section verbs are listed.
 *
 * `generic` is the server's list: seven tools that take the section as an
 * argument (generic.ts). `per_section` is the list from before them, one tool
 * per section and verb, which a client asks for with `?tools=per-section` on
 * the server's address. It is kept to measure the two against each other, and
 * for a client that does better with a section's fields in the schema. Every
 * name is callable under either.
 */
export type ToolListing = 'generic' | 'per_section';

/** A JSON Schema object, as narrow as this file needs it to be. */
export interface JsonSchema {
	type: string;
	properties?: Record<string, unknown>;
	required?: string[];
	items?: unknown;
	description?: string;
	enum?: string[];
	additionalProperties?: boolean;
}

export interface McpTool {
	name: string;
	description: string;
	inputSchema: JsonSchema;
	annotations: ToolAnnotations;
}

/**
 * The argument every tool takes, and the one place this server refuses to be
 * helpful.
 *
 * The key already binds a profile, so this is redundant in the happy case —
 * which is exactly what makes it worth requiring. An agent that has remembered
 * a profile id from a previous session, against a key since re-bound to a
 * different profile, gets an error rather than a write into the wrong person's
 * history. The alternative is inferring it, and `api/ai/agent/scope.ts` already
 * decided that question for this codebase: guessing is how a thread gets
 * answered from the wrong history.
 */
export const PROFILE_ID_PROPERTY = {
	type: 'integer',
	description: 'The id list_profile_sections returns. Never inferred.'
};

/**
 * Short, because it is on 134 tools: the longer version of what to write here
 * is said once, in `instructionsFor`. The chat binds this property too.
 */
export const RATIONALE_PROPERTY = {
	type: 'string',
	description: 'Why you are making this change, written for the applicant, who reads it.'
};
