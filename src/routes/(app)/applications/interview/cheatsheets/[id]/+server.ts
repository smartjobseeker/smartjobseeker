/**
 * Where the cheat sheet editor was, under Interview Prep. It moved to the
 * profile, beside the stories (planning/STORIES-ON-THE-PROFILE.md in sjs-ops).
 */

import { redirect } from '@sveltejs/kit';
import type { RequestHandler } from './$types';

export const GET: RequestHandler = ({ params }) => {
	redirect(301, `/profile/cheat-sheets/${encodeURIComponent(params.id)}`);
};
