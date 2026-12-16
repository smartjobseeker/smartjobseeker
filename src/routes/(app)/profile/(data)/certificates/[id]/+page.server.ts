import type { PageServerLoad } from './$types';
import { redirect } from '@sveltejs/kit';
import { dbDirect as db } from '#lib/server/db/index.ts';
import { and, asc, eq } from 'drizzle-orm';
import { certificate_skills, certificates } from '#lib/server/db/schema.ts';
import { CERTIFICATES_DEP } from '../certificates-dep';

export const load: PageServerLoad = async ({ params, parent, depends }) => {
	// The skill chips, the file and the version tags save themselves and then
	// invalidate this, as they do the list.
	depends(CERTIFICATES_DEP);
	const layoutData = await parent();

	if (!layoutData.selectedProfile) {
		redirect(302, '/home');
	}

	const id = parseInt(params.id);
	if (isNaN(id)) {
		redirect(302, '/profile/certificates');
	}

	const certificate = await db.query.certificates.findFirst({
		where: and(eq(certificates.id, id), eq(certificates.profile_id, layoutData.selectedProfile.id)),
		with: {
			certificate_skills: {
				columns: { id: true, name: true },
				orderBy: asc(certificate_skills.sort)
			},
			file: { columns: { filename_download: true, type: true, filesize: true } }
		}
	});

	if (!certificate) {
		redirect(302, '/profile/certificates');
	}

	return { certificate, profileId: layoutData.selectedProfile.id };
};
