import { redirect } from '@sveltejs/kit';

// Settings export is a card on the Export page since 2026-12-20; its file
// still downloads from ./download.
export const load = () => {
	redirect(301, '/data/profile-export');
};
