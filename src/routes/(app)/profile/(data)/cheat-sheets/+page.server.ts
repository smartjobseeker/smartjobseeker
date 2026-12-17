import type { PageServerLoad } from './$types';
import { redirect } from '@sveltejs/kit';
import { dbDirect as db } from '#lib/server/db/index.ts';
import { asc, eq } from 'drizzle-orm';
import { cheat_sheets } from '#lib/server/db/schema.ts';

export const load: PageServerLoad = async ({ parent }) => {
	const layoutData = await parent();

	if (!layoutData.selectedProfile) {
		redirect(302, '/home');
	}

	const profileId = layoutData.selectedProfile.id;

	// The general cheat sheets, the ones for every interview. One for a single
	// application is a letter on that application.
	const cheatsheets = await db.query.cheat_sheets.findMany({
		where: eq(cheat_sheets.profile_id, profileId),
		orderBy: asc(cheat_sheets.sort)
	});

	// Label for the assistant's "I can see this page" chip. The context itself is
	// resolved server-side from the route — see ai-chat/chat-context.ts.
	const chatContext = { label: 'Cheat sheets' };

	return {
		cheatsheets,
		profileId,
		chatContext
	};
};
