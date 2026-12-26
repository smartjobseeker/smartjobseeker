/**
 * What the page that shows a conversation timeline hands it: the text and its
 * versions, how things are worded, and the callbacks that store every change.
 * The parts of the timeline read it through one object, whose fields are
 * getters on the props of ConversationTimeline, so they stay current.
 */
import type {
	ConversationEntry,
	DeleteScope,
	TurnLabels
} from '#lib/server/ai-chat/entity-versions.ts';
import type { AssistantRequest } from '#lib/texts/assistant-requests.ts';
import type { TextDraftSource } from '#lib/texts/text-draft.svelte.ts';
import type { VersionMark } from '#lib/texts/text-marks.ts';

export interface TimelineProps {
	conversation: ConversationEntry[];
	/**
	 * Null means no AI thread exists yet: the composer offers the two
	 * thread-starting steps (advice / generate) instead of a followup message.
	 */
	aiChatId: number | null;
	/** Placeholder for the "write my own version" editor. */
	placeholder: string;
	/** Human labels per version source (entity-specific wording). */
	labels: TurnLabels;
	/**
	 * Start an AI thread. `instructions` is the applicant's optional brief for
	 * that first turn, typed in the composer — blank runs the plain prompt.
	 */
	onGenerate: (mode: 'generate' | 'advice' | 'auto', instructions?: string) => Promise<void>;
	onReview: () => Promise<void>;
	/**
	 * Send a message to the AI thread. `mode: 'apply_advice'` marks the text as
	 * the editor's own request ("Write a version from this advice"), which the
	 * server runs like any message but does not record as the applicant's.
	 */
	onSendFollowup: (
		text: string,
		opts: {
			updateContent: boolean;
			replaceVersionId?: number;
			lastShownId?: number;
			mode?: 'apply_advice';
		}
	) => Promise<void>;
	/**
	 * `lastShownId`, here and in the other two that remove entries, is the last
	 * one the timeline showed when it was asked for: the server removes none after
	 * it, which another tab or a connected app may have added since.
	 */
	onSaveVersion: (
		content: string,
		opts: { deleteAfterVersionId?: number; lastShownId?: number }
	) => Promise<void>;
	/**
	 * Optional: put a version in use as the entity's text without trimming later
	 * versions, for a text that is never finished (a story, a cheat sheet, a
	 * post). When omitted, "Use" is hidden, and so is the badge that says which
	 * version is in use: both hang off this prop.
	 */
	onApplyVersion?: (content: string) => Promise<void>;
	/**
	 * The same for a letter and an answer, whose versions are marked final and
	 * sent instead ($lib/texts/text-marks.ts). Pass one of the two.
	 */
	onMarkVersion?: (versionId: number, mark: VersionMark) => Promise<void>;
	/** Whether "Mark as sent" is here. An email's is on its own page, and logs it. */
	sentByHand?: boolean;
	/**
	 * The day the application this text goes out with was sent, null while it is
	 * not. A draft an AI wrote that nobody used is not marked sent with it when a
	 * connected app set that day, so the page offers to.
	 */
	applicationSentOn?: string | null;
	/**
	 * Optional: remove one entry from the trail, rewinding the thread to just
	 * before it. `scope` is 'response' to drop the AI's reply while keeping the
	 * applicant's message (so it can be edited and sent again), or 'turn' to
	 * drop the whole exchange. Enables the per-entry delete + "regenerate"
	 * affordances; without it the timeline is append-only.
	 */
	onDelete?: (versionId: number, scope: DeleteScope, lastShownId: number) => Promise<void>;
	/**
	 * Optional: have the assistant do it, in the chat beside the page, whose
	 * versions arrive in this timeline. Takes the place of every AI step of
	 * this component's own (`onGenerate`, `onReview`, `onSendFollowup`), so a
	 * text is written with the AI in one place. Pass it only where the
	 * assistant can write versions (`config.assistantAgent`).
	 */
	onAskAssistant?: (request: AssistantRequest) => Promise<void>;
	/** Optional, with `onAskAssistant`: open the chat for the user to say it themselves. */
	onOpenAssistant?: () => Promise<void>;
	/** The entity's current text, which the version in use is told by. */
	currentContent?: string | null;
	/** Noun for the apply affordance, e.g. "answer". */
	applyNoun?: string;
	/**
	 * Whether the timeline owns the "write / paste my own version" surface. When
	 * false, the host supplies its own manual editor (e.g. the STAR fields on
	 * the story editor) and this component hides its markdown composer + the
	 * per-version inline Edit, so there's one manual surface, not two. AI actions
	 * (advice/generate/send/review) and version history stay. Defaults true —
	 * letters and questions are unaffected.
	 */
	ownVersionEditor?: boolean;
	/**
	 * When true, the pre-thread composer collapses the separate "AI advice" and
	 * "AI generate" buttons into one "Send to AI" that runs the model-decides
	 * `auto` turn (draft vs. advice, per message), plus quick "Write a draft" /
	 * "Get advice" starter chips. When false, the two explicit buttons show (the
	 * pre-pilot behaviour).
	 *
	 * Defaults false, but every caller now passes true — cover letters,
	 * application questions, interview stories and cheat sheets — so the
	 * `false` branch is unreached in the app and only survives as the fallback
	 * for a caller that omits the prop.
	 */
	autoMode?: boolean;
	/**
	 * Whether a generation is currently in flight for this entity, tracked
	 * server-side so it survives a refresh. Shows a resumable "AI is working…"
	 * banner that polls for the result. Independent of the ephemeral `busy`
	 * spinner (which only covers a generation started in THIS tab).
	 */
	generating?: boolean;
	/** Where the edit in progress is kept. Read once, when the timeline mounts. */
	draftSource?: TextDraftSource;
}

/** The props with their defaults filled in. */
export type TimelineHost = Readonly<
	TimelineProps &
		Required<
			Pick<
				TimelineProps,
				| 'sentByHand'
				| 'applicationSentOn'
				| 'currentContent'
				| 'applyNoun'
				| 'ownVersionEditor'
				| 'autoMode'
				| 'generating'
			>
		>
>;
