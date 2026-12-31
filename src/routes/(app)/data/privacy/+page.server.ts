import { redirect } from '@sveltejs/kit';

/** Its one choice is on Account Settings now. Privacy policies up to 2026-12-30 link here. */
export const load = () => {
	redirect(301, '/settings/legal');
};
