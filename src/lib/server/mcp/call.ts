/**
 * What a tool call actually does.
 *
 * The order is fixed and every step is on our side of the boundary: verify the
 * key, check the stated profile against the one it is bound to, resolve the
 * target through the registry's own targeting, read the current values, decide
 * the tier from them, combine that with the credential's scope, and then either
 * write or record a request.
 *
 * Nothing here trusts an argument. The profile comes from the key, the label
 * comes from the database, the tier comes from what the row currently holds,
 * and `executeCapability` re-authorizes and re-validates on the far side of all
 * of it. What the agent supplies is field values and a rationale — the two
 * things only it can know.
 *
 * ## Elicitation is not implemented, and that is a decision
 *
 * The design called for confirming Tier 2 inline where the client supports
 * `elicitation/create`, falling back to a deep link. Two things make the
 * fallback the mechanism rather than the fallback:
 *
 *  - Client support is uneven, so the link has to exist and work regardless.
 *    A confirmation path that only some clients take is a second code path
 *    covering a fraction of calls, and the covered fraction is the one already
 *    running in an attentive user's terminal.
 *  - It would cost this server its statelessness. Elicitation is a
 *    server→client *request*, and over streamable HTTP the reply arrives as a
 *    separate POST that has to be correlated by session — which means holding
 *    sessions in memory. That is precisely the shape of the port-9333 tunnel
 *    registry, the app's known blocker on running more than one node.
 *
 * So Tier 2 records the request, notifies, and returns a link. The record is
 * written before anyone is asked, so it never depends on what the client can
 * do.
 */

import {
	DOCUMENT_TOOLS,
	isMcpCapability,
	isReadTool,
	type ReadTool,
	type ToolListing,
	MCP_CAPABILITIES,
	UPLOAD_TOOL,
	IMAGE_UPLOAD_TOOL,
	JOBS_UPLOAD_TOOL,
	SET_UP_BROWSER_TOOL,
	LIST_DEVICES_TOOL
} from './tools';
import { isFoldedTool, namingFolded, routeFolded } from './folded';
import { isGenericTool, routeGeneric } from './generic';
import { REQUEST_UPLOAD_TOOL } from './upload-kinds';
import type { VerifiedMcpKey } from './keys';
import { type Args, type ToolResult, argInt, fail, type ReadActor } from './call/result';
import { listProfileSections, readProfileSection, listMedia } from './call/read-profile';
import {
	requestFileUpload,
	requestImageUpload,
	requestJobsUpload,
	requestUpload,
	setUpBrowser,
	listDevices
} from './call/setup';
import { type Wording, runWrite } from './call/write';
import {
	listJobs,
	readJob,
	listApplications,
	readApplication,
	readActivityEntry
} from './call/read-applications';
import {
	listTexts,
	listResumeVersions,
	readText,
	listDocuments,
	readDocument
} from './call/read-texts';
import { listChanges, listPendingChanges } from './call/read-changes';
import { readGuide } from './call/read-guide';
import { listImportTasks, listJobPlatforms } from './call/read-imports';

export { type ReadActor, type ToolResult } from './call/result';

/**
 * The profile the caller says it means, checked against the one it may reach.
 *
 * A mismatch is an error and never a silent redirect to the bound profile. An
 * agent that has remembered an id from a session before the key was re-bound is
 * exactly the case this catches, and writing "helpfully" to the right profile
 * would hide the fact that the agent's whole picture is of a different one.
 */
function profileMismatch(args: Args, key: VerifiedMcpKey): ToolResult | null {
	const stated = argInt(args, 'profile_id');
	if (stated === null) {
		return fail(
			'profile_id is required. Call list_profile_sections to find which one this key is bound to.'
		);
	}
	if (stated !== key.profileId) {
		return fail(
			`This key is bound to profile ${key.profileId}, not ${stated}. It cannot read or ` +
				`change any other profile.`
		);
	}
	return null;
}

export async function callTool(
	name: string,
	args: Args,
	key: VerifiedMcpKey,
	/** The list this client was given, which a read's wording follows. */
	listing: ToolListing = 'generic'
): Promise<ToolResult> {
	const reader: ReadActor = { ...key, listing };

	if (name === 'list_profile_sections') {
		// Does not take a profile_id, because it is how an agent
		// learns which one it has. Requiring it here would be a chicken-and-egg.
		return listProfileSections(reader);
	}
	// Nor does this one: it is about the app, and the same for every profile.
	if (name === 'read_guide') return readTool(name, args, reader);

	const mismatch = profileMismatch(args, key);
	if (mismatch) return mismatch;

	if (isReadTool(name)) return readTool(name, args, reader);

	if (name === REQUEST_UPLOAD_TOOL) return requestUpload(args, key);
	if (name === UPLOAD_TOOL) return requestFileUpload(args, key);
	if (name === IMAGE_UPLOAD_TOOL) return requestImageUpload(args, key);
	if (name === JOBS_UPLOAD_TOOL) return requestJobsUpload(args, key);
	if (name === SET_UP_BROWSER_TOOL) return setUpBrowser(args, key);
	if (name === LIST_DEVICES_TOOL) return listDevices(key);

	if (!isGenericTool(name) && !isFoldedTool(name) && !isMcpCapability(name)) {
		return fail(`No tool named "${name}".`);
	}

	if (key.scope === 'read') {
		return fail(
			`This key is read-only, so it cannot change anything. Its scope is set on the ` +
				`applicant's MCP keys page.`
		);
	}

	// Where the client was given the generic list, what a result says about other
	// tools names the ones in it.
	const listed: Wording | undefined =
		listing === 'generic' ? { say: namingFolded, short: {} } : undefined;

	// A generic verb names the section's own capability, and from here the call
	// is that capability's: the same validation, tier, request and history as
	// under its per-section name, which stays callable whichever list was served.
	if (isGenericTool(name)) {
		const routed = routeGeneric(name, args, MCP_CAPABILITIES);
		if ('error' in routed) return fail(routed.error);
		const { short } = routed;
		if (!short) return runWrite(routed.capability, routed.args, key, listed);
		// A delete of something that is not a section: the capability calls its id
		// and its field by other names than the call did.
		return runWrite(routed.capability, routed.args, key, {
			short,
			say: (text) => {
				let said = text;
				for (const [full, sent] of Object.entries(short)) said = said.replaceAll(full, sent);
				return listed ? listed.say(said) : said;
			}
		});
	}

	// The same for a verb over the kinds of text, project or entry. Its result is
	// worded for the call that was made: the short field names, and the tools
	// the list has.
	if (isFoldedTool(name)) {
		const routed = routeFolded(name, args, MCP_CAPABILITIES);
		if ('error' in routed) return fail(routed.error);
		return runWrite(routed.capability, routed.args, key, routed);
	}

	return runWrite(name, args, key, listed);
}

/**
 * One read, for whoever is reading. The MCP route arrives here from `callTool`
 * with its key, once the stated profile has been checked against it; the chat
 * arrives with the turn's actor and no `profile_id` in the arguments, since
 * the actor says which profile and the model was never given the field.
 */
export async function readTool(name: ReadTool, args: Args, key: ReadActor): Promise<ToolResult> {
	if (name === 'list_profile_sections') return listProfileSections(key);

	// The read scope, enforced here and not only by hiding the tool. A client
	// that remembers a tool list from before the key was re-minted, or one that
	// simply tries a name it read about, gets the same answer as a write above
	// its scope: a refusal that names where to change it.
	if (key.readScope !== 'documents' && (DOCUMENT_TOOLS as readonly string[]).includes(name)) {
		return fail(
			`This key reads the applicant's own record — their profile, jobs and ` +
				`applications — and not the documents and messages they have collected. ` +
				`They can widen it on their MCP keys page; there is nothing you can do ` +
				`from here.`
		);
	}

	switch (name) {
		case 'read_profile_section':
			return readProfileSection(args, key);
		case 'list_jobs':
			return listJobs(args, key);
		case 'read_job':
			return readJob(args, key);
		case 'list_applications':
			return listApplications(args, key);
		case 'read_application':
			return readApplication(args, key);
		case 'list_texts':
			return listTexts(args, key);
		case 'list_resume_versions':
			return listResumeVersions(key);
		case 'read_text':
			return readText(args, key);
		case 'read_activity_entry':
			return readActivityEntry(args, key);
		case 'list_documents':
			return listDocuments(args, key);
		case 'read_document':
			return readDocument(args, key);
		case 'list_changes':
			return listChanges(args, key);
		case 'list_media':
			return listMedia(key);
		case 'list_job_platforms':
			return listJobPlatforms(key);
		case 'list_import_tasks':
			return listImportTasks(args, key);
		case 'read_guide':
			return readGuide(args, key);
		default:
			return listPendingChanges(args, key);
	}
}
