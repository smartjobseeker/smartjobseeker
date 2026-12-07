import type { RequestHandler } from './$types';
import { completeProfileDocx } from '#lib/server/profile/complete-profile-docx.ts';
import {
	completeProfileFilename,
	loadCompleteProfile
} from '#lib/server/profile/complete-profile.ts';

/** The complete profile as a Word file, built on each request; owner only. */
export const GET: RequestHandler = async ({ params, url, locals }) => {
	const complete = await loadCompleteProfile(
		params.slug,
		locals.user?.id,
		url.searchParams.get('lang')
	);
	const buffer = await completeProfileDocx(complete.document);
	return new Response(new Uint8Array(buffer), {
		headers: {
			'Content-Type': 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
			'Content-Disposition': `attachment; filename="${completeProfileFilename(complete, 'docx')}"`,
			'Cache-Control': 'private, no-store'
		}
	});
};
