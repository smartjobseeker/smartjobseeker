import { loadCompleteProfile } from '#lib/server/profile/complete-profile.ts';
import type { PageServerLoad } from './$types';

/**
 * The complete profile, owner only: every row, no version
 * (#lib/complete-profile.ts). The page carries the document model and nothing
 * else of the profile tree. Its PDF prints this page (complete.pdf).
 */
export const load: PageServerLoad = async ({ params, url, locals }) => {
	const complete = await loadCompleteProfile(
		params.slug,
		locals.user?.id,
		url.searchParams.get('lang')
	);
	locals.documentLocale = complete.document.locale ?? undefined;
	return { document: complete.document };
};
