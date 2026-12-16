import type { PageServerLoad } from './$types';
import { redirect } from '@sveltejs/kit';
import { dbDirect as db } from '#lib/server/db/index.ts';
import { and, eq } from 'drizzle-orm';
import { references } from '#lib/server/db/schema.ts';

export const load: PageServerLoad = async ({ params, parent }) => {
	const layoutData = await parent();

	if (!layoutData.selectedProfile) {
		redirect(302, '/home');
	}

	const id = parseInt(params.id);
	if (isNaN(id)) {
		redirect(302, '/profile/references');
	}

	const reference = await db.query.references.findFirst({
		where: and(eq(references.id, id), eq(references.profile_id, layoutData.selectedProfile.id))
	});

	if (!reference) {
		redirect(302, '/profile/references');
	}

	return { reference };
};
