import type { Actions, PageServerLoad } from './$types';
import { error, fail, redirect } from '@sveltejs/kit';
import { config } from '#lib/server/config.ts';
import { dbDirect as db } from '#lib/server/db/index.ts';
import { and, eq } from 'drizzle-orm';
import { application_letters, applications } from '#lib/server/db/schema.ts';
import { getSelectedProfileId } from '../../../../profile/utils';
import {
	buildConversation,
	type ConversationEntry,
	deleteVersionEntry,
	ensureBaselineVersion,
	type DeleteScope,
	LETTER_VERSIONS,
	recordVersion,
	recordVersionIfChanged,
	scoreVersionUse,
	trimVersionsAfter,
	type VersionSource
} from '#lib/server/ai-chat/entity-versions.ts';
import { isGenerating } from '#lib/server/ai-chat/ai-generation-status.ts';
import { isStaffViewer } from '#lib/server/auth/guards.ts';
import { TEXT_KINDS, TITLE_MAX } from '#lib/server/texts/profile-texts.ts';
import { markEmailSent, setReplyTo } from '#lib/server/texts/letter-email.ts';

// Version `source` values and the ConversationEntry shape live in the shared
// engine; re-export the type so +page.svelte keeps importing it from here.
export type { ConversationEntry } from '#lib/server/ai-chat/entity-versions.ts';

export const load: PageServerLoad = async ({ parent, params, url, locals }) => {
	const layoutData = await parent();
	const application = layoutData.application;

	// Handle "new" letter (not yet created in DB)
	if (params.letterId === 'new') {
		const letterType = url.searchParams.get('type') || 'cover_letter';
		return {
			isNew: true,
			letter: {
				id: 0,
				letter_type: letterType,
				title: null as string | null,
				status: 'draft',
				content: null,
				ai_chat_id: null,
				ai_chat_response: null,
				reply_to_record_id: null as number | null,
				sent_record_id: null as number | null,
				date_created: new Date(),
				date_updated: null
			},
			conversation: [],
			generating: false,
			assistantWrites: config.assistantAgent
		};
	}

	const letterId = parseInt(params.letterId);
	if (isNaN(letterId)) {
		error(400, 'Invalid letter ID');
	}

	const letter = application.application_letters.find((l) => l.id === letterId);

	if (!letter) {
		error(404, 'Letter not found');
	}

	let conversation = await buildConversation(LETTER_VERSIONS, letterId, {
		includeRetrievalDetail: isStaffViewer(locals)
	});

	// Letters written before the version trail existed have no rows — surface the
	// saved content as an initial version so the timeline isn't blank. The first
	// AI/save turn persists this baseline for real (ensureBaselineVersion).
	if (conversation.length === 0 && letter.content) {
		const initial: ConversationEntry = {
			versionId: -1,
			type: 'manual_edit',
			content: letter.content,
			aiFeedback: null,
			userRequest: null,
			date: letter.date_updated ?? letter.date_created ?? null
		};
		conversation = [initial];
	}

	return {
		isNew: false,
		letter,
		conversation,
		generating: await isGenerating('letter', letterId),
		// Without the agent the chat cannot add versions, and the page keeps its own AI steps.
		assistantWrites: config.assistantAgent
	};
};

export const actions: Actions = {
	create: async ({ request, locals, cookies, params }) => {
		const user = locals.user;
		if (!user) return fail(401, { error: 'Not authenticated' });

		const profileId = await getSelectedProfileId(cookies, user.id);
		if (!profileId) return fail(400, { error: 'No profile selected' });

		const appId = parseInt(params.id);
		if (isNaN(appId)) return fail(400, { error: 'Invalid application ID' });

		const existing = await db.query.applications.findFirst({
			where: and(eq(applications.id, appId), eq(applications.profile_id, profileId))
		});
		if (!existing) return fail(404, { error: 'Application not found' });

		const formData = await request.formData();
		const letterType = formData.get('letter_type') as string;
		const content = formData.get('content') as string | null;
		const source = (formData.get('source') as string) || 'manual_edit';

		if (!letterType) return fail(400, { error: 'Letter type is required' });

		const [newLetter] = await db
			.insert(application_letters)
			.values({
				application_id: appId,
				letter_type: letterType,
				content: content || null,
				status: 'draft',
				date_created: new Date()
			})
			.returning();

		// If content was provided, also create a version
		if (content) {
			await recordVersion(LETTER_VERSIONS, {
				entityId: newLetter.id,
				content,
				source: source as VersionSource
			});
		}

		redirect(303, `/applications/${appId}/texts/${newLetter.id}`);
	},

	/**
	 * Name the letter, or take its name away again.
	 *
	 * Separate from `update`, which is about the text and its versions: a name is
	 * not a draft of anything, so it saves on its own and records no version.
	 *
	 * An empty field clears the name rather than being refused, which is the
	 * difference between this and the cheat sheet's title. A letter always has a
	 * name to fall back on — its type — so "no name" is a state worth being able
	 * to return to, and the list reads fine in it.
	 */
	rename: async ({ request, locals, cookies, params }) => {
		const user = locals.user;
		if (!user) return fail(401, { error: 'Not authenticated' });

		const profileId = await getSelectedProfileId(cookies, user.id);
		if (!profileId) return fail(400, { error: 'No profile selected' });

		const appId = parseInt(params.id);
		const letterId = parseInt(params.letterId);
		if (isNaN(appId) || isNaN(letterId)) return fail(400, { error: 'Invalid letter' });

		const owner = await db.query.applications.findFirst({
			where: and(eq(applications.id, appId), eq(applications.profile_id, profileId))
		});
		if (!owner) return fail(404, { error: 'Application not found' });

		const formData = await request.formData();
		const title = (formData.get('title') as string | null)?.trim();
		if (title && title.length > TITLE_MAX) {
			return fail(400, { error: `A name can be at most ${TITLE_MAX} characters` });
		}

		await db
			.update(application_letters)
			.set({ title: title || null, date_updated: new Date() })
			.where(
				and(eq(application_letters.id, letterId), eq(application_letters.application_id, appId))
			);

		return { success: true };
	},

	update: async ({ request, locals, cookies, params }) => {
		const user = locals.user;
		if (!user) return fail(401, { error: 'Not authenticated' });

		const profileId = await getSelectedProfileId(cookies, user.id);
		if (!profileId) return fail(400, { error: 'No profile selected' });

		const appId = parseInt(params.id);
		if (isNaN(appId)) return fail(400, { error: 'Invalid application ID' });

		const letterId = parseInt(params.letterId);
		if (isNaN(letterId)) return fail(400, { error: 'Invalid letter ID' });

		const existing = await db.query.applications.findFirst({
			where: and(eq(applications.id, appId), eq(applications.profile_id, profileId))
		});
		if (!existing) return fail(404, { error: 'Application not found' });

		const letter = await db.query.application_letters.findFirst({
			where: and(
				eq(application_letters.id, letterId),
				eq(application_letters.application_id, appId)
			)
		});
		if (!letter) return fail(404, { error: 'Letter not found' });

		const formData = await request.formData();
		const content = formData.get('content') as string;
		const status = formData.get('status') as string;
		const source = (formData.get('source') as string) || 'manual_edit';
		const deleteAfterVersionId = formData.get('deleteAfterVersionId');

		// If saving a previous version, delete all versions after it first. What the
		// save is then a change *to* is the version it rewound onto, not the letter
		// the trimmed versions had left behind.
		let previousContent = letter.content;
		if (deleteAfterVersionId) {
			const afterId = parseInt(deleteAfterVersionId as string);
			if (!isNaN(afterId)) {
				const { remainingContent } = await trimVersionsAfter(LETTER_VERSIONS, letterId, afterId);
				previousContent = remainingContent;
			}
		}

		// Preserve a pre-version-era letter as a baseline before recording this save.
		await ensureBaselineVersion(LETTER_VERSIONS, letterId, letter.content);

		await db
			.update(application_letters)
			.set({
				content: content || null,
				status: status || 'draft',
				date_updated: new Date()
			})
			.where(eq(application_letters.id, letterId));

		// Only records when content actually changed and is non-empty.
		await recordVersionIfChanged(LETTER_VERSIONS, {
			entityId: letterId,
			newContent: content || null,
			previousContent,
			source: source as VersionSource
		});

		return { success: true };
	},

	// Apply a specific version's content as the live letter, without trimming any
	// later versions — a non-destructive "use this version" pointer update. The
	// content already exists as a version, so no new version is recorded.
	applyVersion: async ({ request, locals, cookies, params }) => {
		const user = locals.user;
		if (!user) return fail(401, { error: 'Not authenticated' });

		const profileId = await getSelectedProfileId(cookies, user.id);
		if (!profileId) return fail(400, { error: 'No profile selected' });

		const appId = parseInt(params.id);
		if (isNaN(appId)) return fail(400, { error: 'Invalid application ID' });

		const letterId = parseInt(params.letterId);
		if (isNaN(letterId)) return fail(400, { error: 'Invalid letter ID' });

		const existing = await db.query.applications.findFirst({
			where: and(eq(applications.id, appId), eq(applications.profile_id, profileId))
		});
		if (!existing) return fail(404, { error: 'Application not found' });

		const letter = await db.query.application_letters.findFirst({
			where: and(
				eq(application_letters.id, letterId),
				eq(application_letters.application_id, appId)
			)
		});
		if (!letter) return fail(404, { error: 'Letter not found' });

		const formData = await request.formData();
		const content = (formData.get('content') as string | null)?.trim() || null;
		if (!content) return fail(400, { error: 'Nothing to apply' });

		// One definition of "put this text on the row", shared with the MCP verb
		// that asks for the same thing. Four copies of this update is what it
		// replaces, and the story's was the one worth not having twice: its
		// markdown has to fan back out into five columns.
		await TEXT_KINDS.letter.setText(letterId, profileId, content);
		scoreVersionUse(TEXT_KINDS.letter.versions, letterId, content);

		return { success: true };
	},

	// Remove one entry from the letter's version trail, rewinding the thread to
	// just before it. `scope` says whether the applicant's own message survives.
	deleteEntry: async ({ request, locals, cookies, params }) => {
		const user = locals.user;
		if (!user) return fail(401, { error: 'Not authenticated' });

		const profileId = await getSelectedProfileId(cookies, user.id);
		if (!profileId) return fail(400, { error: 'No profile selected' });

		const appId = parseInt(params.id);
		if (isNaN(appId)) return fail(400, { error: 'Invalid application ID' });

		const letterId = parseInt(params.letterId);
		if (isNaN(letterId)) return fail(400, { error: 'Invalid letter ID' });

		const existing = await db.query.applications.findFirst({
			where: and(eq(applications.id, appId), eq(applications.profile_id, profileId))
		});
		if (!existing) return fail(404, { error: 'Application not found' });

		const letter = await db.query.application_letters.findFirst({
			where: and(
				eq(application_letters.id, letterId),
				eq(application_letters.application_id, appId)
			)
		});
		if (!letter) return fail(404, { error: 'Letter not found' });

		const formData = await request.formData();
		const versionId = parseInt(formData.get('versionId') as string);
		if (isNaN(versionId)) return fail(400, { error: 'Invalid version' });
		const scope: DeleteScope = formData.get('scope') === 'response' ? 'response' : 'turn';

		const { existed, aiChatId, liveContent, rewind } = await deleteVersionEntry(
			LETTER_VERSIONS,
			letterId,
			versionId,
			{ scope, committedContent: letter.content }
		);
		if (!existed) return fail(404, { error: 'Version not found' });

		await db
			.update(application_letters)
			.set({
				ai_chat_id: aiChatId,
				// The letter only moves when the delete took the version it was
				// showing; a deliberate pick further back stands.
				...(rewind ? { content: liveContent, date_updated: new Date() } : {})
			})
			.where(eq(application_letters.id, letterId));

		return { success: true };
	},

	/**
	 * Point an email at the Activity entry it answers; an empty value clears it.
	 * See letter-email.ts.
	 */
	replyTo: async ({ request, locals, cookies, params }) => {
		const owned = await ownedLetter(locals, cookies, params);
		if ('error' in owned) return owned.error;

		const raw = ((await request.formData()).get('record_id') as string | null)?.trim() || '';
		const recordId = raw ? parseInt(raw) : null;
		if (recordId !== null && isNaN(recordId)) return fail(400, { error: 'Invalid entry' });

		const result = await setReplyTo(owned.letterId, owned.appId, recordId);
		if (!result.ok) return fail(400, { error: result.error });
		return { success: true };
	},

	/**
	 * The applicant sent this email from their own mail: log it on the Activity
	 * tab and mark it sent. Once only; see markEmailSent.
	 */
	markSent: async ({ locals, cookies, params }) => {
		const owned = await ownedLetter(locals, cookies, params);
		if ('error' in owned) return owned.error;

		const result = await markEmailSent(owned.letterId, owned.appId, owned.profileId);
		if (!result.ok) return fail(400, { error: result.error });
		return { success: true, sentRecordId: result.recordId };
	},

	delete: async ({ locals, cookies, params }) => {
		const user = locals.user;
		if (!user) return fail(401, { error: 'Not authenticated' });

		const profileId = await getSelectedProfileId(cookies, user.id);
		if (!profileId) return fail(400, { error: 'No profile selected' });

		const appId = parseInt(params.id);
		if (isNaN(appId)) return fail(400, { error: 'Invalid application ID' });

		const letterId = parseInt(params.letterId);
		if (isNaN(letterId)) return fail(400, { error: 'Invalid letter ID' });

		const existing = await db.query.applications.findFirst({
			where: and(eq(applications.id, appId), eq(applications.profile_id, profileId))
		});
		if (!existing) return fail(404, { error: 'Application not found' });

		const letter = await db.query.application_letters.findFirst({
			where: and(
				eq(application_letters.id, letterId),
				eq(application_letters.application_id, appId)
			)
		});
		if (!letter) return fail(404, { error: 'Letter not found' });

		await db.delete(application_letters).where(eq(application_letters.id, letterId));

		redirect(303, `/applications/${appId}/texts`);
	}
};

/**
 * The signed-in profile's application and letter named in the URL, or the
 * failure to return. The two email actions use it; the older actions above
 * each spell the same checks out.
 */
async function ownedLetter(
	locals: App.Locals,
	cookies: Parameters<typeof getSelectedProfileId>[0],
	params: { id?: string; letterId?: string }
) {
	const user = locals.user;
	if (!user) return { error: fail(401, { error: 'Not authenticated' }) };

	const profileId = await getSelectedProfileId(cookies, user.id);
	if (!profileId) return { error: fail(400, { error: 'No profile selected' }) };

	const appId = parseInt(params.id ?? '');
	const letterId = parseInt(params.letterId ?? '');
	if (isNaN(appId) || isNaN(letterId)) return { error: fail(400, { error: 'Invalid letter' }) };

	const owner = await db.query.applications.findFirst({
		where: and(eq(applications.id, appId), eq(applications.profile_id, profileId)),
		columns: { id: true }
	});
	if (!owner) return { error: fail(404, { error: 'Application not found' }) };

	return { profileId, appId, letterId };
}
