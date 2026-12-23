/**
 * The text open on the page the chat sits beside: a letter or an answer the
 * user is working on with the assistant.
 *
 * On these two pages the assistant is the text's editor. It holds the newest
 * version in full, what it answers, what the user asked for in earlier
 * versions and how this kind of text is written, and it adds versions with
 * `add_<kind>_version`. The version goes straight onto the page's timeline
 * (chat-text-versions.ts): it overwrites nothing, and the user picks the one
 * that is used, so there is no card to approve.
 *
 * The verb is the one a connected app has over MCP, with two differences that
 * come from the page. A connected app is told to stop when an unused version
 * is waiting; here the user is looking at that version, and "make it shorter"
 * is about it. And a connected app has to read the text and what it answers;
 * here both are in the prompt.
 *
 * Route and params come from the client, so the row is read as this profile's
 * and has to belong to the application the route names.
 */
import { and, desc, eq, isNotNull } from 'drizzle-orm';
import { dbDirect as db } from '#lib/server/db/index.ts';
import { application_letters } from '#lib/server/db/schema.ts';
import { replyToText } from '#lib/server/texts/letter-email.ts';
import {
	readOwnedText,
	summarizeTextVersions,
	TEXT_KINDS,
	TEXT_READ_CHARS
} from '#lib/server/texts/profile-texts.ts';
import { LETTER_TYPE_LABELS } from '#lib/texts/letter-label.ts';
import { sameText } from '#lib/utils/same-text.ts';
import type { ToolDefinition } from '#lib/server/llm/index.ts';
import { CAPABILITIES, type CapabilityActor, type LiveCapability } from './capabilities';
import type { VersionSource } from './entity-versions';
import { textFieldNames, type TextCapability } from './text-version-capabilities';
import {
	ANSWER_LENGTH,
	ANSWER_REVIEW,
	CHEAT_SHEET_GUIDELINES,
	CHEAT_SHEET_REVIEW,
	COVER_LETTER_GUIDELINES,
	COVER_LETTER_REVIEW,
	EMAIL_GUIDELINES,
	EMAIL_REVIEW
} from './text-writing-rules';

/** The kinds the assistant edits beside their page. The others keep their own field for now. */
export type OpenTextKind = 'letter' | 'question';

export interface OpenText {
	/** `add_<kind>_version` on this one row, live for the turn. */
	live: LiveCapability;
	/** The prompt's block about it. */
	prompt: string;
}

/** The guidelines say where a note goes in the page editor's JSON; the chat has a reply. */
function forChat(rules: string): string {
	return rules
		.replaceAll('say so in "feedback"', 'say so in your reply')
		.replaceAll(', in "revisedText" either', '')
		.replaceAll(' (and set revisedText to null)', '');
}

const RECORDS_RULE =
	'- Use the records of what has happened on this application only where they genuinely help. ' +
	'Never imply a conversation, meeting or relationship that is not recorded in them: the letter ' +
	'may well predate any of it.';

/** How each sort of text is written and reviewed, as the page's own prompts have it. */
export const WRITING: Record<string, { write: string; review: string }> = {
	cover_letter: {
		write: `${COVER_LETTER_GUIDELINES}\n${RECORDS_RULE}`,
		review: COVER_LETTER_REVIEW
	},
	cheat_sheet: { write: CHEAT_SHEET_GUIDELINES, review: CHEAT_SHEET_REVIEW },
	email: { write: forChat(EMAIL_GUIDELINES), review: forChat(EMAIL_REVIEW) },
	question: {
		write:
			`- Write ONE complete answer in the first person, as the applicant. Not options, not ` +
			`advice about how to answer.\n${ANSWER_LENGTH}\n` +
			RECORDS_RULE.replace('the letter may', 'the answer may'),
		review: forChat(ANSWER_REVIEW)
	}
};

/** Who wrote the newest version, in the prompt's terms. */
function writtenBy(source: VersionSource): string {
	if (source === 'manual_edit') return 'written by the user themselves';
	if (source === 'agent_revision') return 'written by an app the user connected';
	return "written by you or the page's own AI";
}

/** The most earlier requests worth repeating, and how much of each. */
const EARLIER_REQUESTS = 8;
const REQUEST_CHARS = 400;

/** What the user asked for in earlier versions, oldest first: a new chat has not heard it. */
async function earlierRequests(kind: OpenTextKind, id: number): Promise<string[]> {
	const { table, fk, id: versionId } = TEXT_KINDS[kind].versions;
	const rows: { request: string }[] = await db
		.select({ request: table.user_request })
		.from(table)
		.where(and(eq(fk, id), isNotNull(table.user_request)))
		.orderBy(desc(versionId))
		.limit(EARLIER_REQUESTS);
	return rows
		.map(({ request }) => request.trim())
		.filter(Boolean)
		.map((text) => (text.length > REQUEST_CHARS ? `${text.slice(0, REQUEST_CHARS)}…` : text))
		.reverse();
}

export async function resolveOpenText(
	kind: OpenTextKind,
	id: number,
	applicationId: number,
	actor: CapabilityActor
): Promise<OpenText | null> {
	const row = await readOwnedText(kind, id, actor.profileId);
	if (!row || row.applicationId !== applicationId) return null;

	const letter =
		kind === 'letter'
			? await db.query.application_letters.findFirst({
					where: eq(application_letters.id, id),
					columns: { letter_type: true, application_id: true, reply_to_record_id: true }
				})
			: undefined;
	const [trail, requests, replyTo] = await Promise.all([
		summarizeTextVersions(kind, [id]).then((all) => all.get(id)),
		earlierRequests(kind, id),
		letter ? replyToText(letter) : ''
	]);

	const capability: TextCapability = `add_${kind}_version`;
	const target = { id, label: row.label, path: row.path };
	const current = await CAPABILITIES[capability].current(target, actor);
	const noun = letter
		? (LETTER_TYPE_LABELS[letter.letter_type] ?? 'letter').toLowerCase()
		: TEXT_KINDS[kind].noun;

	return {
		live: { capability, targets: [target], current },
		prompt: renderOpenText({
			capability,
			id,
			noun,
			label: row.label,
			question: kind === 'question' ? (row.prompt ?? '') : null,
			replyTo,
			text: String(current.text ?? ''),
			version: trail?.count ?? 0,
			writtenBy: trail ? writtenBy(trail.latest.source) : null,
			inUse: !!row.committed && sameText(String(current.text ?? ''), row.committed),
			usesOther: !!row.committed?.trim(),
			requests,
			rules: WRITING[letter?.letter_type ?? kind] ?? WRITING.cover_letter
		})
	};
}

interface OpenTextView {
	capability: TextCapability;
	id: number;
	/** "cover letter", "email", "answer". */
	noun: string;
	label: string;
	question: string | null;
	/** The message an email replies to, with its own heading; see replyToText. */
	replyTo: string;
	text: string;
	/** The newest version's number, 0 when the text has no timeline yet. */
	version: number;
	writtenBy: string | null;
	inUse: boolean;
	/** Whether the text holds something else than the newest version. */
	usesOther: boolean;
	requests: string[];
	rules: { write: string; review: string };
}

export function renderOpenText(view: OpenTextView): string {
	const { capability, noun, text } = view;
	const tooLong = text.length > TEXT_READ_CHARS;

	const state = !text.trim()
		? `### What it says now\n\nNothing yet: the ${noun} is empty.`
		: [
				`### What it says now${
					view.version
						? ` (version ${view.version}${view.writtenBy ? `, ${view.writtenBy}` : ''})`
						: ''
				}`,
				view.inUse || !view.version
					? ''
					: view.usesOther
						? `The user has not picked this version as their ${noun} yet; an earlier one is in use. ` +
							`A change they ask for is still a change to this one.`
						: `The user has not picked this version as their ${noun} yet. A change they ask for ` +
							`is a change to this one.`,
				tooLong
					? `It is ${text.length} characters, too long for you to rewrite whole. Read it with ` +
						`read_text and give advice; the user edits it on the page.`
					: text
			]
				.filter(Boolean)
				.join('\n\n');

	return [
		`## The text open on this page`,
		`The user has their ${noun} open beside this chat${
			view.question === null ? ` ("${view.label}")` : ''
		}: text_id ${view.id}. "It", "this" and a request that names no text mean this ${noun}.`,
		view.question === null ? '' : `### The question it answers\n\n${view.question}`,
		view.replyTo.replace(/^## /, '### '),
		state,
		view.requests.length
			? `### What the user asked for in earlier versions\n\nStill in force unless a later message ` +
				`says otherwise.\n${view.requests.map((r) => `- ${r.replace(/\s*\n\s*/g, ' ')}`).join('\n')}`
			: '',
		`### Working on it

You write this ${noun} with ${capability}, and this tool works differently from the ones that change a record. There is no card and nothing to approve: the version is added to the page as soon as you have replied, next to the earlier ones, and the user decides which one they use. So:
- Asked to write it or change it, in whatever words, call ${capability} with the COMPLETE new text, once. Do not ask permission first, and never put the text in your reply: they read it on the page.
- Asked a question, for advice or for a review, answer in your reply and write no version. A message about HOW to write it, or whether something should go in, is a question. Offer to write it where that helps.
- Then reply in a sentence or two: what you wrote it from or what you changed, and anything you left out or were unsure of. Say you added a version, never that the ${noun} was changed or sent.
- Changing it, keep everything it already says and change only what was asked: whole texts lose details when they are rewritten, so carry over every name, number and point. Keep the user's own voice, and keep wording they wrote themselves unless they ask for it to change.
- What the user asks to have in it goes in, even where it makes the ${noun} longer than you would write it.
- When they ask for something back from an earlier version, take its wording from that version (read_text lists them) or from this conversation, not from memory.
- Never invent a fact to fill a gap. When the ${noun} needs one you do not have, write it without, and ask for it in your reply.`,
		`### How this ${noun} is written\n\n${view.rules.write}`,
		`### When they ask for a review of it

Talk to them directly, warm but concise, and focus on what matters most. Don't bring back what was deliberately changed or dropped earlier, and don't repeat suggestions you already made. End by offering to write a version with the changes, if you suggest any.
${view.rules.review}`
	]
		.filter(Boolean)
		.join('\n\n');
}

/** What the page says where its text is not started: `/texts/new` names no row. */
export const UNSTARTED_TEXT =
	'## The text open on this page\n\nThe user has a new text open that is not started, so there ' +
	'is nothing to add a version to yet. Asked to write it, tell them to press "Write a draft" ' +
	'next to "With your assistant" on the page: that starts it and asks you. Do not write the ' +
	'text in your reply.';

/**
 * The version verb as the chat binds it: the MCP tool's name and id, and a
 * description that fits a page with the text on it. The rationale doubles as
 * the note the timeline shows beside the version, so the model writes one
 * account of what it did rather than two.
 */
export function openTextTool(capability: TextCapability, kind: OpenTextKind): ToolDefinition {
	const { content } = textFieldNames(kind);
	const noun = TEXT_KINDS[kind].noun;
	return {
		name: capability,
		description:
			`Add a new version of the ${noun} open on this page. It is added to the page at once, ` +
			`with no approval, and replaces nothing. See "The text open on this page" for when to ` +
			`use it and how the ${noun} is written.`,
		parameters: {
			type: 'object',
			properties: {
				text_id: { type: 'integer', description: `The ${noun}'s text_id, given on this page.` },
				[content]: {
					type: 'string',
					description:
						`The complete new text, ready to use. Not a diff and not only the changed part: ` +
						`what is missing here is missing from the version.`
				},
				rationale: {
					type: 'string',
					description:
						'What you wrote it from, or what you changed and why, in a sentence or two. ' +
						'Shown to the user beside the version.'
				}
			},
			required: ['text_id', content, 'rationale'],
			additionalProperties: false
		}
	};
}
