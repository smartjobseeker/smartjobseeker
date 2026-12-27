/**
 * What the server tells a client about itself when it connects.
 */
import { APP_AREAS } from '#lib/server/ai-chat/ability-manifest.ts';
import type { McpReadScope, McpScope } from '../keys';
import {
	CANNOT_CHANGE_TAIL,
	DELETE_ONLY_WHEN_ASKED,
	FIELDS_REPLACED_OUTRIGHT,
	NO_INVENTED_HISTORY,
	REORDER_ONLY_WHEN_ASKED,
	TAG_MEANINGS
} from '#lib/server/ai-chat/contract-rules.ts';
import { PLAIN_WRITING } from '#lib/server/ai-chat/plain-writing.ts';
import { JOB_SEARCH_SETUP } from '../agent-guides';
import type { ToolListing } from './types';

/** Areas a key that can change things reaches enough of to be told so apart from the rest. */
const REACHED_BY_TOOLS = ['Job Import', 'Add Jobs', 'Devices'];

/**
 * What the client is told at initialize, before it has seen a single tool.
 *
 * The cheapest prose in the server: paid once per connection, where a sentence
 * added to a capability contract is paid per capability per turn. So it carries
 * what is true of every session — what this key reaches, which reads a question
 * usually needs, and what is not applied by the agent at all.
 *
 * The middle one is here because nothing else says it. Every "read this first"
 * on a tool is conditioned on a *write*; a question that only reads had no
 * guidance whatsoever, and an agent answering "how do I fit this role" from
 * `read_application` alone answers from a status and a log with neither the
 * posting nor the applicant in front of it.
 *
 * Deliberately a routing hint and not "gather context first". The general
 * instruction buys the opposite failure — a 60,000-character repository scan
 * pulled in to answer what its summary already answered. What it costs to read
 * a thing stays on the tool that reads it, which the agent has in front of it
 * either way.
 *
 * Varies with the read scope for the same reason the tool list does: naming a
 * tool this credential cannot call is a retry the agent has no way to avoid.
 */
export function instructionsFor(
	readScope: McpReadScope = 'documents',
	scope: McpScope = 'write',
	listing: ToolListing = 'generic'
): string {
	const documents = readScope === 'documents';
	const generic = listing === 'generic';
	const asksFirst = scope === 'propose';
	const areas = APP_AREAS.map((area) => area.name).filter(
		(name) => scope === 'read' || !REACHED_BY_TOOLS.includes(name)
	);

	return [
		`This server reads and changes one job applicant's own record — the profile ` +
			`this key is bound to, the jobs they have collected and the applications ` +
			`they have sent. Call list_profile_sections first: it returns the profile ` +
			`id every other tool needs, and the standing directives the applicant has ` +
			`recorded for anything written or proposed for them.`,

		`Jobs are the exception to "their own": a posting is shared between everyone ` +
			`it matched, so only the ones they typed in by hand can be changed, and only ` +
			`the ones they imported or applied to can be read at all. Postings from ` +
			`elsewhere, such as a recruiter's mail, are added with add_jobs.`,

		`A question about an application is usually a question about more than the ` +
			`application. What was sent and what has happened since is read_application` +
			`${documents ? ', with read_activity_entry for what an entry actually says' : ''}; ` +
			`what was asked for is read_job, with the job_id read_application returns; ` +
			`what the applicant has to offer is read_profile_section` +
			`${documents ? ', and list_documents for the evidence behind it' : ''}. ` +
			`Read what the question needs before answering it.`,

		`Changes that overwrite something the applicant wrote` +
			(generic
				? `, or hide, show, tag, reorder or delete an entry,`
				: `, hide an entry, show a hidden one, change where one prints, reorder a ` +
					`section or delete an entry`) +
			` are not applied by you. They are recorded ` +
			`and the applicant approves them in their own app. There is no tool that ` +
			`approves one: say it is waiting, give ` +
			`them the "review_at" URL that came back with it, and carry on. They ` +
			`decide in their app and you are not told, so do not say later that ` +
			`one is still waiting from memory: each request's result lists what is ` +
			`waiting at that moment, and list_pending_changes says so now. To adjust ` +
			`one before they decide, call the same tool on the same entry again; that ` +
			`revises the waiting request instead of adding one. That link ` +
			`is all they have to act on: give it as each request happens, since a ` +
			`summary at the end tends to drop it.` +
			// The generic list says these two where they are acted on: the "hidden"
			// field in a section's read, and the hide on delete_entry.
			(generic
				? ''
				: ` An entry they want off their CVs from the start is not a ` +
					`hide: add it with its "hidden" field, and it is written hidden. An entry ` +
					`they want off their CVs later is a hide, which can be undone; a delete ` +
					`cannot, so ask for one only when they want the entry gone.`),

		NO_INVENTED_HISTORY.replaceAll('\n', ' '),

		// The one writer no prompt template reaches: an outside agent drafting a
		// profile entry, a letter version or an answer here. The same block the
		// app's own writing prompts carry, so both write to one standard.
		PLAIN_WRITING,

		// What to look up, what to ask and in which order is a page of text, and
		// this has to fit in what a client shows. So it says only where that is.
		...(scope === 'read'
			? []
			: [
					`To set up their job search (sites, import tasks, a browser), read ` +
						`read_guide's "${JOB_SEARCH_SETUP}" first.`
				]),

		// The gap this closes is the mirror of the chat's: an agent holding fifty
		// tools reads the absence of a tool as the absence of the feature, and
		// tells the applicant their own app cannot do a thing it does. Named
		// areas, so the answer is "that is on this page" rather than a refusal.
		// Same list the assistant is given in-app — see ability-manifest.ts.
		`Most of the app has no tool here: ` +
			`${areas.join(', ')}. ` +
			`When they want one of those, name it and say it is theirs to do, not that it ` +
			`cannot be done.`,

		// Names above and addresses there: with the paths, the list took 600 of the
		// characters a client shows. What is said here is when to call it, since a
		// model asked how an app works answers from memory without looking.
		`How the app works, where a page is, what it costs or how to get help is in ` +
			`read_guide: answer from it, not from memory. What it does not cover goes to ` +
			`Send Feedback (/feedback).`,

		// The one place that list is not the whole truth. Five of those areas are
		// partly reachable — enough that an agent told they are out of bounds would
		// refuse work it can do, and little enough that one told they are in bounds
		// would promise a tailored CV it cannot write.
		// Short in the generic list, where the tools it names say the rest
		// themselves and the whole of this has to fit in what a client shows.
		generic
			? `Five of those are partly reachable here: resume versions ` +
				`(list_resume_versions, the *_resume_version tools, and tag_entry for what ` +
				`prints on one), and letters, answers, stories, cheat sheets and posts ` +
				`(list_texts and read_text; each takes a new version, ` +
				(asksFirst
					? `and approving it uses it`
					: `which waits for them, except on an empty letter or answer`) +
				`; send a new one with its text). The rest is theirs to do.`
			: `Five of those overlap with tools here. The versions on Resumes & CVs are ` +
				`listed by list_resume_versions, and can be made, renamed, deleted or made ` +
				`public with the *_resume_version tools; what prints on one is ` +
				`the tag_* tools. Making one applies at once; the other three are requests. Templates ` +
				`and PDF exports there are theirs to do. The letters and answers on an ` +
				`application's texts tab, the stories under Stories, the cheat sheets under ` +
				`Cheat Sheets, and ` +
				`the blog posts under Posts, ` +
				`are readable with list_texts and read_text, and each can take a NEW VERSION ` +
				`in its timeline: a proposal that waits for them to use it, not a change to ` +
				`the text. Where that call is itself a request, approving it uses the version. ` +
				(asksFirst
					? ''
					: `Only a letter or an answer that is still empty takes it at once, as a draft. `) +
				`A new one is started with its text in the same call. ` +
				`Making one of those versions the text is a separate verb again ` +
				`(use_<kind>_version), and it is a request every time: it replaces prose ` +
				`they are going to send, so it goes to them to approve like any other ` +
				`overwrite. The rest of those pages, and everything else listed above, is ` +
				`theirs to do.`,

		// The per-section list says these once here. The generic list has one tool
		// per verb and says each on its tool, where every client shows it.
		...(scope === 'read' || generic ? [] : changeRules())
	].join('\n\n');
}

/**
 * What every change tool of one kind would otherwise say on its own.
 *
 * The tool list is sent whole, and these paragraphs on thirty tools each came
 * to 46,000 of its 320,000 characters, with `profile_id` and `rationale`
 * explained on every tool another 50,000 (measured 2026-12-17). A client gets
 * these once per connection. Only a key that can change something is told:
 * a read key has none of these tools.
 */
function changeRules(): string[] {
	const flat = (text: string) => text.replaceAll('\n', ' ');
	return [
		`Every change tool takes profile_id, the id list_profile_sections returns, and ` +
			`a rationale: why you are making the change, in the applicant's terms. They ` +
			`read it verbatim when a change needs their approval, so write it for them ` +
			`and not for a log. The rules below hold for every tool of the kind named ` +
			`and are not repeated on each one.`,

		`The profile's add_ and edit_ tools: ${flat(FIELDS_REPLACED_OUTRIGHT)} Where a ` +
			`tool says you cannot change a field:${flat(CANNOT_CHANGE_TAIL).replace(' If', ' if')}`,

		`The profile's add_ tools: check what they already have with ` +
			`read_profile_section before proposing one. Adding a second copy of ` +
			`something already there is worse than not adding it: it is a duplicate on ` +
			`every document, and they have to find and remove it.`,

		`Fields ending in a language code, such as ".nl", are what their CV in that ` +
			`language prints in place of the field of the same name. When you change a ` +
			`field, change its translation too, or that CV keeps the old text. Write it as ` +
			`it would be written in that language rather than word for word, keeping ` +
			`names and technical terms. null removes one, and the English prints there ` +
			`instead.`,

		`The tag_ tools:\n${TAG_MEANINGS}`,

		`The delete_ tools: ${flat(DELETE_ONLY_WHEN_ASKED)}`,

		`The reorder_ tools: ${flat(REORDER_ONLY_WHEN_ASKED)}`
	];
}
