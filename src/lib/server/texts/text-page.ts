/**
 * What the page of every text does on the server: load its timeline, and save,
 * use or delete a version of it.
 *
 * A letter, an answer, a story, a cheat sheet and a post each have a page of
 * their own with things only that page has (an email's reply link, a post's
 * publishing). What a version is does not differ between them, so it is here
 * once, over the kinds in `profile-texts.ts`.
 */
import { type Actions, type Cookies, fail } from '@sveltejs/kit';
import { eq } from 'drizzle-orm';
import { config } from '#lib/server/config.ts';
import { dbDirect as db } from '#lib/server/db/index.ts';
import { applications } from '#lib/server/db/schema.ts';
import { getSelectedProfileId } from '#lib/server/profile/selected-profile.ts';
import { type GenerationEntity, isGenerating } from '#lib/server/ai-chat/ai-generation-status.ts';
import {
	buildConversation,
	type ConversationEntry,
	deleteVersionEntry,
	ensureBaselineVersion,
	KeptVersionError,
	latestContent,
	recordVersionIfChanged,
	versionRefusal,
	scoreVersionUse,
	trimVersionsAfter,
	type VersionBinding
} from '#lib/server/ai-chat/entity-versions.ts';
import { normalizeForKind } from '#lib/server/ai-chat/text-version-capabilities.ts';
import { VERSION_MARKS, type VersionMark } from '#lib/texts/text-marks.ts';
import { markedVersions, markVersion } from './version-marks';
import { setTextThread, TEXT_KINDS, type TextKind } from './profile-texts';
import { clearSavedDraft, readDraft } from './text-drafts';

/**
 * The day a text marked sent went out: with its application, when that is sent and
 * nothing of the text was yet. Null for today.
 */
async function sentWithApplication(
	versions: VersionBinding,
	textId: number,
	applicationId: number | null
): Promise<string | null> {
	if (applicationId === null) return null;
	if ((await markedVersions(versions, textId)).some((v) => v.sent_on)) return null;
	const [row] = await db
		.select({ on: applications.application_sent_date })
		.from(applications)
		.where(eq(applications.id, applicationId))
		.limit(1);
	return row?.on ?? null;
}

/** What a generation is filed under, which for a cheat sheet predates the kind's name. */
const generationEntity = (kind: TextKind): GenerationEntity =>
	kind === 'cheat_sheet' ? 'cheatsheet' : kind;

/**
 * The timeline part of a text page's data. `live` is the text the row holds: a
 * text from before the trail existed has no versions, and is shown as its first
 * one so the page is not blank. The first save or AI turn records it for real
 * (`ensureBaselineVersion`).
 */
export async function textTimeline(
	kind: TextKind,
	id: number,
	live: { text: string | null; date: Date | null },
	/** `isStaffViewer`, asked by the page: the access-log test looks for it in the routes. */
	staff: boolean
) {
	const recorded = await buildConversation(TEXT_KINDS[kind].versions, id, {
		includeRetrievalDetail: staff
	});
	const conversation: ConversationEntry[] =
		recorded.length === 0 && live.text
			? [{ versionId: -1, type: 'manual_edit', content: live.text, date: live.date }]
			: recorded;
	return {
		conversation,
		/** What was typed here and not saved as a version yet. */
		draft: await readDraft(kind, id),
		generating: await isGenerating(generationEntity(kind), id),
		// Without the agent the chat cannot add versions, and the page keeps its own AI steps.
		assistantWrites: config.assistantAgent
	};
}

/**
 * The text a form action is about, when it is the signed-in profile's, or the
 * failure to return. `applicationId` is the application the URL names, for the
 * kinds that belong to one: a letter does not answer under another's address.
 */
export async function ownedText(
	kind: TextKind,
	{ locals, cookies }: { locals: App.Locals; cookies: Cookies },
	id: string | undefined,
	applicationId?: string
) {
	const user = locals.user;
	if (!user) return { fail: fail(401, { error: 'Not authenticated' }) } as const;

	const profileId = await getSelectedProfileId(cookies, user.id);
	if (!profileId) return { fail: fail(400, { error: 'No profile selected' }) } as const;

	const { noun, read } = TEXT_KINDS[kind];
	const textId = parseInt(id ?? '');
	if (isNaN(textId)) return { fail: fail(400, { error: `Invalid ${noun}` }) } as const;

	const row = await read(textId, profileId);
	if (!row || (applicationId !== undefined && row.applicationId !== parseInt(applicationId))) {
		return { fail: fail(404, { error: `This ${noun} was not found` }) } as const;
	}
	return { row, id: textId, profileId } as const;
}

/** Which of the route's params name the text, and the application it is on. */
type TextParams = (params: Partial<Record<string, string>>) => {
	id: string | undefined;
	applicationId?: string;
};

/** The last entry the page showed when it asked for a delete. Nothing after it is removed. */
function lastShown(form: FormData): number | undefined {
	const id = parseInt(String(form.get('lastShownId') ?? ''));
	return isNaN(id) ? undefined : id;
}

/** A delete that takes too much along, as the failure the page shows. */
async function refusingKept<T>(remove: () => Promise<T>) {
	try {
		return { done: await remove() } as const;
	} catch (error) {
		if (error instanceof KeptVersionError)
			return { fail: fail(409, { error: error.message }) } as const;
		throw error;
	}
}

/** The form actions of a timeline, for one kind's page. */
export function versionActions(kind: TextKind, textParams: TextParams) {
	const { versions, setText } = TEXT_KINDS[kind];
	const owned = (event: Parameters<Actions[string]>[0]) => {
		const { id, applicationId } = textParams(event.params);
		return ownedText(kind, event, id, applicationId);
	};

	return {
		/**
		 * Commit text as a new version and as the live text: a manual edit or the
		 * user's own version. AI turns append theirs server-side. Where versions
		 * carry marks it is a draft like any other, and the text follows the marks.
		 */
		save: async (event) => {
			const text = await owned(event);
			if ('fail' in text) return text.fail;
			const { row, id, profileId } = text;

			const form = await event.request.formData();
			const raw = (form.get('content') as string | null)?.trim();
			const content = raw ? normalizeForKind(kind, raw) : null;

			if (row.marks && !content) return fail(400, { error: 'There is no text to save' });
			const refused = await versionRefusal(versions, id, content);
			if (refused) return fail(400, { error: refused });

			// Saving onto an earlier version removes everything recorded after it.
			// What the save is then a change *to* is that version, not the text the
			// removed ones had left behind.
			let previousContent = row.marks
				? ((await latestContent(versions, id)) ?? row.committed)
				: row.committed;
			const after = parseInt(String(form.get('deleteAfterVersionId') ?? ''));
			if (!isNaN(after)) {
				const trim = await refusingKept(() =>
					trimVersionsAfter(versions, id, after, lastShown(form))
				);
				if ('fail' in trim) return trim.fail;
				previousContent = trim.done.remainingContent;
			}

			await ensureBaselineVersion(versions, id, row.committed);
			if (!row.marks) await setText(id, profileId, content);
			await recordVersionIfChanged(versions, {
				entityId: id,
				newContent: content,
				previousContent,
				source: 'manual_edit'
			});
			await clearSavedDraft(kind, id, raw ?? null);
			return { success: true };
		},

		/** Mark a version of a letter or an answer; see $lib/texts/text-marks.ts. */
		markVersion: async (event) => {
			const text = await owned(event);
			if ('fail' in text) return text.fail;
			const { row, id } = text;

			const form = await event.request.formData();
			const versionId = parseInt(String(form.get('versionId') ?? ''));
			const mark = String(form.get('mark')) as VersionMark;
			if (!row.marks || isNaN(versionId) || !VERSION_MARKS.includes(mark))
				return fail(400, { error: 'Invalid version' });

			// -1 is the version `textTimeline` shows for a text that has none yet.
			const stored = versionId === -1 ? null : versionId;
			const sentOn =
				mark === 'sent' ? await sentWithApplication(versions, id, row.applicationId) : null;
			if (!(await markVersion(versions, id, stored, mark, row.committed, sentOn ?? undefined)))
				return fail(404, { error: 'Version not found' });
			return { success: true };
		},

		/**
		 * Use a version as the live text, keeping the versions after it. Records
		 * none. For the kinds without marks.
		 */
		applyVersion: async (event) => {
			const text = await owned(event);
			if ('fail' in text) return text.fail;

			const form = await event.request.formData();
			const content = (form.get('content') as string | null)?.trim() || null;
			if (!content || text.row.marks) return fail(400, { error: 'Nothing to apply' });

			await setText(text.id, text.profileId, content);
			scoreVersionUse(versions, text.id, content);
			return { success: true };
		},

		/**
		 * Remove one entry from the trail, rewinding the thread to just before it.
		 * `scope` says whether the user's own message survives.
		 */
		deleteEntry: async (event) => {
			const text = await owned(event);
			if ('fail' in text) return text.fail;
			const { row, id, profileId } = text;

			const form = await event.request.formData();
			const versionId = parseInt(String(form.get('versionId') ?? ''));
			if (isNaN(versionId)) return fail(400, { error: 'Invalid version' });

			const removal = await refusingKept(() =>
				deleteVersionEntry(versions, id, versionId, {
					scope: form.get('scope') === 'response' ? 'response' : 'turn',
					committedContent: row.committed,
					lastShownId: lastShown(form)
				})
			);
			if ('fail' in removal) return removal.fail;
			const { existed, aiChatId, liveContent, rewind } = removal.done;
			if (!existed) return fail(404, { error: 'Version not found' });

			await setTextThread(kind, id, aiChatId);
			// The text only moves when the delete took the version it was showing; a
			// deliberate pick further back stands.
			if (rewind && !row.marks) await setText(id, profileId, liveContent);
			return { success: true };
		}
	} satisfies Actions;
}
