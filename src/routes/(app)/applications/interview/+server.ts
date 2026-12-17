/**
 * Where Interview Prep was. Its stories moved to the profile, and then its
 * cheat sheets followed to the tab next to them (planning/STORIES-ON-THE-PROFILE.md
 * in sjs-ops); links written before that, in the guide, in an assistant's
 * answer or in a bookmark, land here.
 */

import { redirect } from '@sveltejs/kit';
import type { RequestHandler } from './$types';

export const GET: RequestHandler = () => {
	redirect(301, '/profile/cheat-sheets');
};
