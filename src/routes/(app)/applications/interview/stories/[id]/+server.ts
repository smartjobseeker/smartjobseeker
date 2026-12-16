/**
 * Where the story editor used to be. Stories moved to the profile, under the
 * role or project they are about (planning/STORIES-ON-THE-PROFILE.md in
 * sjs-ops); links written before that, in the guide, in an assistant's answer
 * or in a bookmark, land here.
 */

import { redirect } from '@sveltejs/kit';
import type { RequestHandler } from './$types';

export const GET: RequestHandler = ({ params }) => {
	redirect(301, `/profile/stories/${encodeURIComponent(params.id)}`);
};
