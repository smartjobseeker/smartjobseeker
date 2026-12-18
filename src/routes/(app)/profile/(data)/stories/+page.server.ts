/**
 * Stories had a tab of their own here, a list of every story grouped by role.
 * It went on 2026-12-18: a story lives on the role or project it is about
 * (each role's page also lists its projects' stories), and the Experience list
 * holds the ones about nothing yet. The tab sat among the ones that print on a
 * CV, which stories never do. The editor stays at /profile/stories/[id].
 * See planning/STORIES-ON-THE-PROFILE.md in sjs-ops.
 */

import { redirect } from '@sveltejs/kit';

export const load = () => {
	redirect(301, '/profile/work-experience');
};
