import { redirect } from '@sveltejs/kit';

// Settings export is a choice on the Export page (its own page until 2026-12-20); its file
// still downloads from ./download.
export const load = () => {
	redirect(301, '/data/profile-export');
};
