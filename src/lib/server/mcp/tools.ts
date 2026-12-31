/**
 * The tools this server offers, built from the same registry the chat uses.
 *
 * ## Two families, and why the second one arrived later
 *
 * The generated **profile** capabilities were the whole of this server's first
 * cut. Their rows are owned outright — `authorize` is
 * `row.profile_id === actor.profileId` — so an entry id means one row on one
 * profile and there is nothing else to decide.
 *
 * The hand-written **job and application** verbs were held back, because
 * they are page-bound: their `resolve` takes the entity the user is looking at,
 * and over MCP there is no page. The open question was never the write — a job
 * write has always gone through `canEditJob`, which is "you hand-created it and
 * you imported it" — but the *targeting*: naming a job by id is naming a row in
 * a shared table, and reading one by id is a table an agent could walk.
 *
 * `mcp/entities.ts` answers that: an id is resolved against the profile's own
 * scope, and one outside it reads exactly like one that does not exist.
 * Applications never had the question — they carry `profile_id`.
 *
 * ## Why the field names keep their prefix
 *
 * `work_experience.summary` rather than `summary`, even though each tool has its
 * own schema here and could not collide. Because the schema IS
 * `CAPABILITIES[c].fields` — no translation layer, nothing to drift — and
 * because an agent holding seventeen tools benefits from a field name that says
 * which section it belongs to. The contract prose explains the prefix already.
 *
 * ## Why the declared types are strict where the wire types are loose
 *
 * `WIRE_TYPES` is deliberately permissive because a provider generating
 * structured output wanders, and `coerceValue` cleans up afterwards. That
 * coercion still runs here — every call goes through `pickCapabilityFields` —
 * so the schema can afford to say `string` and mean it. An `anyOf: [string,
 * number]` in a tool schema is noise an agent has to read on every call to buy
 * nothing it does not already get.
 */

import type { Capability } from '#lib/server/ai-chat/capabilities.ts';
import { libraryVersions } from '#lib/server/ai-chat/tag-capabilities.ts';
import { APPLICATION_COLLECTION, RESUME_VERSIONS_PAGE, targetingFor } from './entities';
import { isVersionCapability } from '#lib/server/ai-chat/version-capabilities.ts';
import {
	isTextCreateCapability,
	kindForTextCreateCapability
} from '#lib/server/ai-chat/text-create-capabilities.ts';
import { TEXT_KINDS } from '#lib/server/texts/profile-texts.ts';
import type { McpReadScope, McpScope } from './keys';
import { PROFILE_RESOURCES } from '#lib/server/profile/resources.ts';
import type { ProfileActor } from '#lib/server/profile/write.ts';
import { isBasicInfoCapability } from '#lib/server/ai-chat/basic-info-capability.ts';
import { PROFILE_TEXTS_PAGE } from '#lib/server/profile/basic-info.ts';
import { DIRECTIVES_PAGE } from '#lib/server/ai-chat/directive-capability.ts';
import { foldTools, namingFolded } from './folded';
import { genericToolFor, genericTools, sectionFor } from './generic';
import {
	type ToolListing,
	type McpTool,
	PROFILE_ID_PROPERTY,
	RATIONALE_PROPERTY
} from './tools/types';
import { IMPORT_TASKS_PAGE } from '#lib/server/ai-chat/import-task-fields.ts';
import { START_IMPORT_TASKS } from '#lib/server/ai-chat/start-import-capability.ts';
import { AGENT_GUIDE_SLUGS, JOB_SEARCH_SETUP } from './agent-guides';
import { READ_TOOLS, DOCUMENT_TOOLS, readTools } from './tools/read-tools';
import { renderVersions, MCP_CAPABILITIES, writeToolsFor } from './tools/write-tools';
import {
	uploadTool,
	imageUploadTool,
	jobsUploadTool,
	requestUploadTool,
	setUpBrowserTool,
	listDevicesTool
} from './tools/upload-tools';

export type { ToolListing, JsonSchema, McpTool } from './tools/types';
export { DOCUMENT_TOOLS, READ_TOOLS, type ReadTool, isReadTool } from './tools/read-tools';
export {
	MCP_CAPABILITIES,
	isMcpCapability,
	renderParents,
	writeTool,
	writeToolsFor
} from './tools/write-tools';
export { instructionsFor } from './tools/instructions';
export {
	UPLOAD_TOOL,
	IMAGE_UPLOAD_TOOL,
	JOBS_UPLOAD_TOOL,
	SET_UP_BROWSER_TOOL,
	LIST_DEVICES_TOOL
} from './tools/upload-tools';

/** Where the match preferences are seen and edited by hand. */
const MATCH_CONFIG_PAGE = { name: 'Job Preferences', path: '/jobs/import/config' };

export { sectionFor };

/**
 * The tool list, filtered by what the credential may do.
 *
 * A `read` key is not shown the write tools at all. Listing a tool that always
 * refuses is how an agent spends a conversation retrying, and the refusal
 * carries no information it could act on — the fix is on the applicant's
 * settings page, not in the transcript.
 */
export async function toolsFor(
	scope: McpScope,
	readScope: McpReadScope = 'documents',
	actor?: ProfileActor,
	listing: ToolListing = 'generic'
): Promise<McpTool[]> {
	const generic = listing === 'generic';
	const tools: McpTool[] = READ_TOOLS.filter(
		(name) => readScope === 'documents' || !(DOCUMENT_TOOLS as readonly string[]).includes(name)
	).map((name) =>
		name === 'read_profile_section' && generic
			? genericSectionRead(scope !== 'read')
			: name === 'read_guide' && scope !== 'read'
				? guideForAgents()
				: readTools[name]
	);

	if (scope === 'read') return generic ? tools.map(namingListed) : tools;

	// The section verbs as seven tools, and every other capability as its own.
	// The tag verb's list of version names goes on the one tool that takes it.
	const versions =
		generic && actor ? renderVersions(await libraryVersions(actor.profileId)) : undefined;

	const listed = [
		...tools,
		...(generic
			? genericTools(
					MCP_CAPABILITIES,
					{ profileId: PROFILE_ID_PROPERTY, rationale: RATIONALE_PROPERTY },
					versions
				)
			: []),
		...(generic ? [requestUploadTool] : [uploadTool, imageUploadTool, jobsUploadTool]),
		setUpBrowserTool,
		listDevicesTool,
		// The per-section list takes the paragraphs every add, edit, tag, reorder and
		// delete repeats off each tool and says them once, in the instructions
		// (`changeRules`). The generic list leaves them on the one tool that still
		// carries any, since its instructions say none.
		...(generic
			? await writeToolsFor(
					MCP_CAPABILITIES.filter((c) => !genericToolFor(c)),
					actor
				)
			: await writeToolsFor(MCP_CAPABILITIES, actor, { saidOnce: true }))
	];

	// The tools that differ only by the kind of text, project or entry they act
	// on, as one each (folded.ts), and every description naming the tools this
	// list has.
	return generic ? foldTools(listed, MCP_CAPABILITIES).map(namingListed) : listed;
}

/** `read_guide` for a key that can change things: with the agent's own guides (agent-guides.ts). */
function guideForAgents(): McpTool {
	const tool = readTools.read_guide;
	const { section } = tool.inputSchema.properties as Record<string, { enum: string[] }>;
	return {
		...tool,
		description:
			`${tool.description}\n\n` +
			`"${JOB_SEARCH_SETUP}" is written for you: read it before you set up job imports for them.`,
		inputSchema: {
			...tool.inputSchema,
			properties: { section: { ...section, enum: [...section.enum, ...AGENT_GUIDE_SLUGS] } }
		}
	};
}

/**
 * A description that points at a tool the generic list does not have, pointing
 * at the one it does.
 *
 * The contracts are the registry's, written when every section and every kind
 * had a tool of its own, and they name each other: the resume version verbs say
 * "the tag_* tools" put an entry on a version, an empty letter says which tool
 * writes its text. In the generic list none of those is a tool, and an agent
 * told to look for one finds nothing.
 */
function namingListed(tool: McpTool): McpTool {
	return {
		...tool,
		description: namingFolded(
			tool.description
				.replaceAll('the tag_* tools', 'tag_entry')
				.replaceAll('(tag_*)', '(tag_entry)')
		)
	};
}

/**
 * `read_profile_section` as the generic list describes it: the read that also
 * says how the section is changed, and names the tag verb by its one name. A
 * key that cannot write is told about no change tool it does not have.
 */
function genericSectionRead(canWrite: boolean): McpTool {
	const tool = readTools.read_profile_section;
	const description = tool.description.replace(
		`and the\nsection's tag_ tool takes a new one whole.`,
		canWrite ? `and\ntag_entry takes a new one whole.` : `and they change it there.`
	);
	return {
		...tool,
		description: canWrite
			? `${description}\n\n` +
				`It also says how the section is changed: the field names add_entry and ` +
				`edit_entry take in "fields", which of them an add must give, the entries a ` +
				`parent field may name, and what a reorder or a delete covers there.`
			: description
	};
}

/**
 * The reads the chat does not bind. It knows its profile and holds the
 * directives in its prompt (list_profile_sections), and its thread replays
 * what each turn proposed and whether it was applied (list_changes,
 * list_pending_changes); the changes feed is a page.
 */
export const CHAT_HELD_BACK_READS = [
	'list_profile_sections',
	'list_changes',
	'list_pending_changes',
	// The library is read to name a picture to a project's picture verbs, and
	// the chat is offered none of them (project-image-capabilities.ts).
	'list_media',
	// Import tasks have a form of their own, and the chat's room for tools is
	// short (planning/IMPORT-TASKS-MCP.md).
	'list_job_platforms',
	'list_import_tasks'
] as const;

/**
 * A tool's schema without `profile_id`. The chat's executor acts for one
 * profile and supplies it (mcp/call.ts ReadActor), so the model has no id to
 * get wrong — the opposite reason to the one every MCP tool requires it for
 * (PROFILE_ID_PROPERTY), and the same conclusion.
 */
export function withoutProfileId(tool: McpTool): McpTool {
	const { profile_id: _, ...properties } = tool.inputSchema.properties ?? {};
	return {
		...tool,
		inputSchema: {
			...tool.inputSchema,
			properties,
			required: (tool.inputSchema.required ?? []).filter((name) => name !== 'profile_id')
		}
	};
}

/**
 * The read tools as the chat binds them: twelve of the eighteen, without
 * `profile_id`, and naming the size the chat reads at where a description
 * names the server's, so the model expects the slice it gets.
 */
export function chatReadTools(sliceChars: number): McpTool[] {
	const slice = sliceChars.toLocaleString('en-US');
	return READ_TOOLS.filter(
		(name) => !(CHAT_HELD_BACK_READS as readonly string[]).includes(name)
	).map((name) => {
		const tool = withoutProfileId(readTools[name]);
		return { ...tool, description: tool.description.replace(/\b60,?000\b/g, slice) };
	});
}

/**
 * Where a person would change this by hand, for a result that has to say so.
 *
 * A section has one page for the whole list; a job or an application has one
 * per row, so that answer needs the id and lives in `entities.ts`.
 */
export function pageFor(capability: Capability): { name: string; path: string } | null {
	// The create capabilities have no targeting to ask and no section to slice:
	// the row they make is new, and where it lives is a property of the verb.
	// Without this the applied-result has no "remove it again from…" line, which
	// is the only thing that tells the applicant where a wrong row went.
	if (capability === 'add_application') return APPLICATION_COLLECTION;
	if (capability === 'add_import_task' || capability === START_IMPORT_TASKS) {
		return IMPORT_TASKS_PAGE;
	}
	// Versions are made, renamed and deleted on one page, with no section.
	if (isVersionCapability(capability)) return RESUME_VERSIONS_PAGE;
	// The settings row has a page and no section, so `sectionFor` cannot find it
	// either. Without this an agent's applied-result would say a preference was
	// changed and not where it can be seen or put back.
	if (capability === 'edit_match_config') return MATCH_CONFIG_PAGE;
	// The same shape: a profile-wide set with one page and no section.
	if (capability === 'edit_directives') return DIRECTIVES_PAGE;
	// And the profile row's own texts, which are on its About You page.
	if (isBasicInfoCapability(capability)) return PROFILE_TEXTS_PAGE;
	if (isTextCreateCapability(capability)) {
		return TEXT_KINDS[kindForTextCreateCapability(capability)].collection;
	}

	const section = sectionFor(capability);
	if (!section) return null;
	const resource = PROFILE_RESOURCES[section];
	return resource ? { name: resource.page.name, path: resource.page.path } : null;
}

/**
 * The page that lists what this capability changes, whichever kind it is.
 *
 * `pageFor` leaves out the verbs that name a job, an application or a text,
 * because their page needs the row's id. The changes feed wants the list for
 * those too, when the row's own page is not known. Every capability has an
 * answer here, and a test holds them to it: the feed once kept a list of its
 * own, and a change of the profile texts had no link because it was not on it.
 */
export function listPageFor(capability: Capability): { name: string; path: string } | null {
	// Makes jobs and names none, so neither of the two below can place it.
	if (capability === 'add_jobs') return targetingFor('edit_job_details')?.collection ?? null;
	return pageFor(capability) ?? targetingFor(capability)?.collection ?? null;
}
