import type { RequestHandler } from './$types';
import {
	completeProfileFilename,
	loadCompleteProfile
} from '#lib/server/profile/complete-profile.ts';
import { completeProfilePdf } from '#lib/server/profile/complete-profile-pdf.ts';

/** The complete profile as a PDF, printed on each request; owner only. */
export const GET: RequestHandler = async ({ params, url, locals }) => {
	// Loaded here too, for the owner check before a browser starts, and for the
	// language the page will resolve.
	const complete = await loadCompleteProfile(
		params.slug,
		locals.user?.id,
		url.searchParams.get('lang')
	);
	const buffer = await completeProfilePdf(complete);
	return new Response(new Uint8Array(buffer), {
		headers: {
			'Content-Type': 'application/pdf',
			'Content-Disposition': `attachment; filename="${completeProfileFilename(complete, 'pdf')}"`,
			'Cache-Control': 'private, no-store'
		}
	});
};
