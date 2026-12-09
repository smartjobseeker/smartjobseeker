import type { RequestHandler } from './$types';
import {
	completeProfileFilename,
	loadCompleteProfile
} from '#lib/server/profile/complete-profile.ts';
import {
	completeProfileFile,
	storedFileResponse
} from '#lib/server/profile/complete-profile-exports.ts';

/** The complete profile as a PDF: the stored one, printed first if there is none; owner only. */
export const GET: RequestHandler = async ({ params, url, locals, request }) => {
	const complete = await loadCompleteProfile(
		params.slug,
		locals.user?.id,
		url.searchParams.get('lang')
	);
	const stored = await completeProfileFile(complete, 'pdf');
	return storedFileResponse(request, stored, {
		contentType: 'application/pdf',
		filename: completeProfileFilename(complete, 'pdf')
	});
};
