import type { Actions, PageServerLoad } from './$types';
import { error, fail, redirect } from '@sveltejs/kit';
import { config } from '#lib/server/config.ts';
import { dbDirect as db } from '#lib/server/db/index.ts';
import { and, eq } from 'drizzle-orm';
import { application_letters, applications } from '#lib/server/db/schema.ts';
import { getSelectedProfileId } from '../../../../profile/utils';
import {
	recordVersion,
	VERSION_CHARS_MAX,
	LETTER_VERSIONS,
	type VersionSource
} from '#lib/server/ai-chat/entity-versions.ts';
import { TITLE_MAX } from '#lib/server/texts/profile-texts.ts';
import { isStaffViewer } from '#lib/server/auth/guards.ts';
import { ownedText, textTimeline, versionActions } from '#lib/server/texts/text-page.ts';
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
				content: null,
				ai_chat_id: null,
				ai_chat_response: null,
				reply_to_record_id: null as number | null,
				sent_record_id: null as number | null,
				date_created: new Date(),
				date_updated: null
			},
			conversation: [],
			draft: null,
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

	return {
		isNew: false,
		letter,
		...(await textTimeline(
			'letter',
			letterId,
			{ text: letter.content, date: letter.date_updated ?? letter.date_created },
			isStaffViewer(locals)
		))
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
		if (content && content.length > VERSION_CHARS_MAX) {
			return fail(400, { error: `A text can have ${VERSION_CHARS_MAX} characters.` });
		}

		const [newLetter] = await db
			.insert(application_letters)
			.values({
				application_id: appId,
				letter_type: letterType,
				content: content || null,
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
	rename: async (event) => {
		const owned = await ownedText('letter', event, event.params.letterId, event.params.id);
		if ('fail' in owned) return owned.fail;

		const formData = await event.request.formData();
		const title = (formData.get('title') as string | null)?.trim();
		if (title && title.length > TITLE_MAX) {
			return fail(400, { error: `A name can be at most ${TITLE_MAX} characters` });
		}

		await db
			.update(application_letters)
			.set({ title: title || null, date_updated: new Date() })
			.where(eq(application_letters.id, owned.id));

		return { success: true };
	},

	...versionActions('letter', (params) => ({ id: params.letterId, applicationId: params.id })),

	/**
	 * Point an email at the Activity entry it answers; an empty value clears it.
	 * See letter-email.ts.
	 */
	replyTo: async (event) => {
		const owned = await ownedText('letter', event, event.params.letterId, event.params.id);
		if ('fail' in owned) return owned.fail;

		const raw = ((await event.request.formData()).get('record_id') as string | null)?.trim() || '';
		const recordId = raw ? parseInt(raw) : null;
		if (recordId !== null && isNaN(recordId)) return fail(400, { error: 'Invalid entry' });

		const result = await setReplyTo(owned.id, parseInt(event.params.id), recordId);
		if (!result.ok) return fail(400, { error: result.error });
		return { success: true };
	},

	/**
	 * The applicant sent this email from their own mail: log it on the Activity
	 * tab and mark it sent. Once only; see markEmailSent.
	 */
	markSent: async (event) => {
		const owned = await ownedText('letter', event, event.params.letterId, event.params.id);
		if ('fail' in owned) return owned.fail;

		const result = await markEmailSent(owned.id, parseInt(event.params.id), owned.profileId);
		if (!result.ok) return fail(400, { error: result.error });
		return { success: true, sentRecordId: result.recordId };
	},

	delete: async (event) => {
		const owned = await ownedText('letter', event, event.params.letterId, event.params.id);
		if ('fail' in owned) return owned.fail;

		await db.delete(application_letters).where(eq(application_letters.id, owned.id));

		redirect(303, `/applications/${event.params.id}/texts`);
	}
};
