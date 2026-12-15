import { loadPublicDocument } from '#lib/server/profile/public-document.ts';
import type { PageServerLoad } from './$types';

export const load: PageServerLoad = (event) => loadPublicDocument(event, 'resume');
