import type { Actions, PageServerLoad } from './$types';
import { error, fail } from '@sveltejs/kit';
import { dbDirect as db } from '#lib/server/db/index.ts';
import { and, eq } from 'drizzle-orm';
import { cheat_sheets } from '#lib/server/db/schema.ts';
import { touchProfile } from '#lib/server/profile/touch-profile.ts';
import { isStaffViewer } from '#lib/server/auth/guards.ts';
import { ownedText, textTimeline, versionActions } from '#lib/server/texts/text-page.ts';
import { htmlToMarkdown } from '#lib/utils/html-to-markdown.ts';

export const load: PageServerLoad = async ({ parent, params, locals }) => {
	const { selectedProfile } = await parent();
	if (!selectedProfile) error(404, 'No profile selected');

	const cheatSheetId = parseInt(params.id);
	if (isNaN(cheatSheetId)) error(400, 'Invalid cheat sheet ID');

	const sheet = await db.query.cheat_sheets.findFirst({
		where: and(eq(cheat_sheets.id, cheatSheetId), eq(cheat_sheets.profile_id, selectedProfile.id))
	});
	if (!sheet) error(404, 'Cheat sheet not found');

	// Legacy sheets were authored as HTML; the editor works in Markdown. Normalize
	// on read (non-destructive — the stored HTML persists until the next save).
	const currentContent = htmlToMarkdown(sheet.content);

	return {
		sheet: { ...sheet, content: currentContent },
		...(await textTimeline(
			'cheat_sheet',
			cheatSheetId,
			{ text: currentContent, date: sheet.date_updated ?? sheet.date_created },
			isStaffViewer(locals)
		))
	};
};

export const actions: Actions = {
	...versionActions('cheat_sheet', (params) => ({ id: params.id })),

	// Persist the title — a separate concern from content versioning.
	saveTitle: async (event) => {
		const owned = await ownedText('cheat_sheet', event, event.params.id);
		if ('fail' in owned) return owned.fail;
		const { id, profileId } = owned;

		const formData = await event.request.formData();
		const title = (formData.get('title') as string | null)?.trim();
		if (!title) return fail(400, { error: 'Title cannot be empty' });

		await db
			.update(cheat_sheets)
			.set({
				title,
				date_updated: new Date()
			})
			.where(eq(cheat_sheets.id, id));

		await touchProfile(profileId, { printed: false });
		return { success: true };
	}
};
