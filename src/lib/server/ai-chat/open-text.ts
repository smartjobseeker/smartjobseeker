/**
 * The text open on the page the chat sits beside: a letter, an answer, a
 * story, a cheat sheet or a post the user is working on with the assistant.
 *
 * On these pages the assistant is the text's editor. It holds the newest
 * version in full, what it is about or answers, what the user asked for in earlier
 * versions and how this kind of text is written, and it adds versions with
 * `add_<kind>_version`. The version goes straight onto the page's timeline
 * (chat-text-versions.ts): it overwrites nothing, and the user picks the one
 * that is used, so there is no card to approve. On a letter or an answer that
 * says something already it waits there for "Use" ($lib/texts/text-marks.ts).
 *
 * The verb is the one a connected app has over MCP, with two differences that
 * come from the page. A connected app is told to stop when an unused version
 * is waiting; here the user is looking at that version, and "make it shorter"
 * is about it, also when it is the assistant's own that waits. And a connected
 * app has to read the text and what it answers; here both are in the prompt.
 *
 * Route and params come from the client, so the row is read as this profile's,
 * and a letter or an answer has to belong to the application the route names.
 */
import { and, desc, eq, isNotNull } from 'drizzle-orm';
import { dbDirect as db } from '#lib/server/db/index.ts';
import {
	application_letters,
	cheat_sheets,
	posts,
	project_stories
} from '#lib/server/db/schema.ts';
import { readPostSubject } from '#lib/server/posts/subject.ts';
import { pinnedProjectForStory, storySubjectLine } from '#lib/server/profile/project-stories.ts';
import { replyToText } from '#lib/server/texts/letter-email.ts';
import {
	isNamedKind,
	readOwnedText,
	summarizeTextVersions,
	TEXT_KINDS,
	TEXT_READ_CHARS,
	type TextKind,
	type TextRow
} from '#lib/server/texts/profile-texts.ts';
import { LETTER_TYPE_LABELS } from '#lib/texts/letter-label.ts';
import type { TextStatus } from '#lib/texts/text-marks.ts';
import { sameText } from '#lib/utils/same-text.ts';
import type { ToolDefinition } from '#lib/server/llm/index.ts';
import { CAPABILITIES, type CapabilityActor, type LiveCapability } from './capabilities';
import type { VersionSource } from './entity-versions';
import type { GenerationContextOption } from './generation-context';
import { buildPostContext, buildSheetContext, buildStoryContext } from './text-about';
import {
	kindForTextCapability,
	textFieldNames,
	type TextCapability
} from './text-version-capabilities';
import {
	ANSWER_LENGTH,
	ANSWER_REVIEW,
	CHEAT_SHEET_GUIDELINES,
	CHEAT_SHEET_REVIEW,
	COVER_LETTER_GUIDELINES,
	COVER_LETTER_REVIEW,
	EMAIL_GUIDELINES,
	EMAIL_REVIEW,
	POST_GUIDELINES,
	POST_QUESTIONS,
	POST_REVIEW,
	POST_REVIEW_POINTS,
	POST_RULE,
	PREP_SHEET_GUIDELINES,
	PREP_SHEET_REVIEW,
	PREP_SHEET_REVIEW_POINTS,
	STORY_FORMAT,
	STORY_GUIDELINES,
	STORY_REVIEW,
	STORY_REVIEW_POINTS
} from './text-writing-rules';

export interface OpenText {
	/** `add_<kind>_version` on this one row, live for the turn. */
	live: LiveCapability;
	/** The prompt's block about it. */
	prompt: string;
	/** What it is about, for ranking the applicant's material beside the message. "" where the page's job says. */
	topic: string;
	/** What the turn's evidence should hold, or leave out, because of it. */
	context: Pick<GenerationContextOption, 'excludePostId' | 'sourceOptions'>;
}

export interface WritingRules {
	write: string;
	review: string;
}

/** The guidelines say where a note goes in the page editor's JSON; the chat has a reply. */
function forChat(rules: string): string {
	return rules
		.replaceAll('say so in "feedback"', 'say so in your reply')
		.replaceAll(', in "revisedText" either', '')
		.replaceAll('in their message below', 'in this conversation')
		.replaceAll('Their profile (below)', 'Their profile');
}

const RECORDS_RULE =
	'- Use the records of what has happened on this application only where they genuinely help. ' +
	'Never imply a conversation, meeting or relationship that is not recorded in them: the letter ' +
	'may well predate any of it.';

/**
 * How each sort of text is written and reviewed, as the page's own prompts have
 * it: an application's letters by their type, the others by kind. A cheat sheet
 * is both, so the profile's is `prep_sheet` here, as its templates call it.
 */
export const WRITING = {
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
	},
	story: {
		write: `- Write the complete story as markdown, ${STORY_FORMAT}\n${STORY_GUIDELINES}`,
		review: `- ${STORY_REVIEW_POINTS}\n${STORY_REVIEW}`
	},
	prep_sheet: {
		write:
			`- One markdown document, with headers (##), bullets (-) and bold (**) for emphasis. It is ` +
			`for every interview, not for one job.\n${PREP_SHEET_GUIDELINES}`,
		review: `- Say ${PREP_SHEET_REVIEW_POINTS}\n${PREP_SHEET_REVIEW}`
	},
	post: {
		write:
			`THE ONE RULE: ${forChat(POST_RULE)}\n\nSo asked to write it when there is no such material, ` +
			`only a title or a topic, add NO version: ${POST_QUESTIONS} This goes before what is said ` +
			`above about writing without asking first.\n\n` +
			`- One markdown document: paragraphs, with ## subheadings only where the post is long enough ` +
			`to need them. Do not repeat the title as a heading.\n${POST_GUIDELINES}`,
		review: `- Say: ${POST_REVIEW_POINTS}\n${POST_REVIEW}`
	}
} satisfies Record<string, WritingRules>;

/** What only one kind can say about its text. */
interface TextAbout {
	/** What to call it, where the kind's own noun is too wide. */
	noun?: string;
	rules: WritingRules;
	/** What it is about or answers, under its own heading; "" when nothing is. */
	about: string;
	topic?: string;
	context?: OpenText['context'];
}

export const NO_POST_MATERIAL =
	'It is not linked to a story or a project with notes of the applicant’s own.';

const aboutBlock = (text: string) => `### What it is about\n\n${text}`;

const ABOUT: Record<TextKind, (row: TextRow) => Promise<TextAbout>> = {
	letter: async ({ id }) => {
		const letter = await db.query.application_letters.findFirst({
			where: eq(application_letters.id, id),
			columns: { letter_type: true, application_id: true, reply_to_record_id: true }
		});
		const type = letter?.letter_type ?? 'cover_letter';
		return {
			noun: (LETTER_TYPE_LABELS[type] ?? 'letter').toLowerCase(),
			rules: (WRITING as Record<string, WritingRules>)[type] ?? WRITING.cover_letter,
			about: letter ? (await replyToText(letter)).replace(/^## /, '### ') : ''
		};
	},
	question: async (row) => ({
		rules: WRITING.question,
		about: `### The question it answers\n\n${row.prompt ?? ''}`
	}),
	story: async ({ id }) => {
		const story = await db.query.project_stories.findFirst({ where: eq(project_stories.id, id) });
		const about = buildStoryContext(
			story?.title ?? null,
			story?.category ?? null,
			story && (await storySubjectLine(story))
		);
		const pinned = story && pinnedProjectForStory(story);
		return {
			rules: WRITING.story,
			about: aboutBlock(about),
			topic: about,
			context: pinned ? { sourceOptions: { projects: { pinned } } } : {}
		};
	},
	cheat_sheet: async ({ id }) => {
		const sheet = await db.query.cheat_sheets.findFirst({
			where: eq(cheat_sheets.id, id),
			columns: { title: true }
		});
		return {
			rules: WRITING.prep_sheet,
			about: aboutBlock(buildSheetContext(sheet?.title ?? null)),
			topic: sheet?.title ?? ''
		};
	},
	post: async ({ id }) => {
		const [post, subject] = await Promise.all([
			db.query.posts.findFirst({
				where: eq(posts.id, id),
				columns: { title: true, summary: true }
			}),
			readPostSubject(id)
		]);
		const about = buildPostContext({
			title: post?.title ?? null,
			summary: post?.summary ?? null,
			subject: subject.label
		});
		return {
			rules: WRITING.post,
			about: `${aboutBlock(about)}\n\n` + (subject.material || NO_POST_MATERIAL),
			topic: about,
			context: { excludePostId: id }
		};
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
async function earlierRequests(kind: TextKind, id: number): Promise<string[]> {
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

/** `applicationId`: the application the page is on, null on a page of the profile. */
export async function resolveOpenText(
	kind: TextKind,
	id: number,
	applicationId: number | null,
	actor: CapabilityActor
): Promise<OpenText | null> {
	const row = await readOwnedText(kind, id, actor.profileId);
	if (!row || row.applicationId !== applicationId) return null;

	const [trail, requests, about] = await Promise.all([
		summarizeTextVersions(kind, [id]).then((all) => all.get(id)),
		earlierRequests(kind, id),
		ABOUT[kind](row)
	]);

	const capability: TextCapability = `add_${kind}_version`;
	const target = { id, label: row.label, path: row.path, marks: row.marks };
	const current = await CAPABILITIES[capability].current(target, actor);
	const text = String(current.draft_text ?? current.text ?? '');
	const working = trail?.working ?? trail?.latest;

	return {
		live: { capability, targets: [target], current },
		topic: about.topic ?? '',
		context: about.context ?? {},
		prompt: renderOpenText({
			capability,
			id,
			noun: about.noun ?? TEXT_KINDS[kind].noun,
			// A question's label is the question cut short, and it follows whole.
			label: kind === 'question' ? null : row.label,
			about: about.about,
			text,
			waiting: trail?.waitingFromApp?.content ?? null,
			waitingIsNewest: trail?.waitingFromApp?.id === trail?.waiting?.id,
			version: trail?.count ?? 0,
			isNewest: !trail?.waiting || trail.waiting.id === working?.id,
			writtenBy: working ? writtenBy(working.source) : null,
			inUse: !!row.committed && sameText(text, row.committed),
			usesOther: !!row.committed?.trim(),
			marks: !!row.marks,
			status: (current.status as TextStatus | undefined) ?? null,
			wentOut: !!current.went_out,
			waits: typeof current.draft_text === 'string',
			requests,
			rules: about.rules
		})
	};
}

interface OpenTextView {
	capability: TextCapability;
	id: number;
	/** "cover letter", "email", "answer". */
	noun: string;
	/** Its name, null where `about` says it. */
	label: string | null;
	/** What it is about or answers, with its own heading; "" when nothing is. */
	about: string;
	text: string;
	/** A version from a connected app the user has not used, which is not `text`. */
	waiting?: string | null;
	/** Whether that one is newer than `text`, or was there before you wrote `text`. */
	waitingIsNewest?: boolean;
	/** How many versions there are, 0 when the text has no timeline yet. */
	version: number;
	/** Whether `text` is the newest of them, so that `version` is its number. */
	isNewest?: boolean;
	writtenBy: string | null;
	inUse: boolean;
	/** Whether the text holds something else than the newest version. */
	usesOther: boolean;
	/** Whether its versions are marked final and sent ($lib/texts/text-marks.ts). */
	marks: boolean;
	/** Where it stands, for one with marks. */
	status?: TextStatus | null;
	/** A version was sent, so only a mark the user sets changes the text. */
	wentOut?: boolean;
	/** The version in view is the assistant's own, and waits for "Use". */
	waits?: boolean;
	requests: string[];
	rules: WritingRules;
}

export function renderOpenText(view: OpenTextView): string {
	const { capability, noun, text } = view;
	const tooLong = text.length > TEXT_READ_CHARS;
	const { isNewest = true, status = null } = view;
	const isMarked = status === 'final' || status === 'sent';
	// Whether what they ask for now waits for "Use". On an empty text it does not.
	const willWait = view.marks && view.usesOther && !view.wentOut;
	// Beside a final version, one the user wrote or passed over has no "Use".
	const waitsNow = willWait && !view.inUse && view.version > 0 && (!isMarked || !!view.waits);

	const state = !text.trim()
		? `### What it says now\n\nNothing yet: the ${noun} is empty.`
		: [
				`### ${waitsNow ? 'The version you are working on' : 'What it says now'}${
					view.version && isNewest
						? ` (version ${view.version}${view.writtenBy ? `, ${view.writtenBy}` : ''})`
						: ''
				}`,
				view.inUse || !view.version
					? ''
					: waitsNow
						? `This version waits: their ${noun} still says an earlier one, until they press ` +
							`"Use" on this one. A change they ask for next is a change to this version, not to ` +
							`the earlier one, unless they say so. read_text gives what the ${noun} says now.`
						: view.marks && isMarked
							? `The user marked an earlier version as ${status}, and their ${noun} still says that ` +
								`one. A change they ask for is still a change to this one.`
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

	const lands = !view.marks
		? 'The user decides which one they use. '
		: willWait
			? `The ${noun} goes on saying what it says until the user presses "Use" on the version. ` +
				`Asked for another change before that, start from the version you wrote last. ` +
				(status === 'final'
					? `They marked it final, and using a new version makes it a draft again. `
					: '')
			: isMarked
				? `The ${noun} stays the version they marked ${status}, until they mark another one final. `
				: `The ${noun} is empty, so this becomes its first draft at once. `;
	const account = willWait
		? `Always end with where it stands: this is a new version, and it is their ${noun} once they ` +
			`press "Use" on it. Never say that the ${noun} was changed, updated or sent.`
		: `Say you added a version, never that the ${noun} was changed or sent.`;

	return [
		`## The text open on this page`,
		`The user has their ${noun} open beside this chat${
			view.label === null ? '' : ` ("${view.label}")`
		}: text_id ${view.id}. "It", "this" and a request that names no text mean this ${noun}.`,
		view.about,
		state,
		view.waiting
			? `### A version that is waiting\n\nAn app the user connected suggested ${
					view.waitingIsNewest === false
						? 'a version, before you wrote the one above'
						: 'a newer version'
				}. The ` +
				`user sees it on the page and has not used it, so it is not their ${noun}. A change they ask ` +
				`for is a change to the text above, unless they mean this version.` +
				(view.waiting.length > TEXT_READ_CHARS ? '' : ` It says:\n\n${view.waiting}`)
			: '',
		view.requests.length
			? `### What the user asked for in earlier versions\n\nStill in force unless a later message ` +
				`says otherwise.\n${view.requests.map((r) => `- ${r.replace(/\s*\n\s*/g, ' ')}`).join('\n')}`
			: '',
		`### Working on it

You write this ${noun} with ${capability}, and this tool works differently from the ones that change a record. There is no card: the version is added to the page as soon as you have replied, next to the earlier ones. ${lands}So:
- Asked to write it or change it, in whatever words, call ${capability} with the COMPLETE new text, once. Do not ask permission first, and never put the text in your reply: they read it on the page.
- You can look things up only a few times before you have to reply. Their profile and what this ${noun} is about are in this prompt already, so write from those. Look up at most one or two specific things you are missing, all at once, and then write it with what you have.
- Asked a question, for advice or for a review, answer in your reply and write no version. A message about HOW to write it, or whether something should go in, is a question. Offer to write it where that helps.
- Then reply in a sentence or two: what you wrote it from or what you changed, and anything you left out or were unsure of. ${account}
- Changing it, keep everything it already says and change only what was asked: whole texts lose details when they are rewritten, so carry over every name, number and point. Keep the user's own voice, and keep wording they wrote themselves unless they ask for it to change.
- What the user asks to have in it goes in, even where it makes the ${noun} longer than you would write it.
- When they ask for something back from an earlier version, take its wording from that version (read_text lists them) or from this conversation, not from memory.
- Never invent a fact to fill a gap. When the ${noun} needs one you do not have, write it without, and ask for it in your reply.`,
		`### How this ${noun} is written\n\n${view.rules.write}`,
		`### When they ask for a review of it

Talk to them directly, warm but concise. After "Fix first", end by offering to write a version with the fixes. When it is ready, stop there: no offer to improve it further.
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
export function openTextTool(capability: TextCapability): ToolDefinition {
	const kind = kindForTextCapability(capability);
	const { content, title } = textFieldNames(kind);
	const noun = TEXT_KINDS[kind].noun;
	return {
		name: capability,
		description:
			`Add a new version of the ${noun} open on this page. It is added to the page at once and ` +
			`replaces nothing: the user picks the version they use. See "The text open on this page" for when to ` +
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
				},
				...(isNamedKind(kind)
					? {
							[title]: {
								type: 'string',
								description: `A short, specific title for the ${noun}, 60 characters at most. Only used while it has none.`
							}
						}
					: {})
			},
			required: ['text_id', content, 'rationale'],
			additionalProperties: false
		}
	};
}
