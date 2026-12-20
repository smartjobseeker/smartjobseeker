import { redirect } from '@sveltejs/kit';

// Settings import is a card on the Import page since 2026-12-20.
export const load = () => {
	redirect(301, '/data/profile-import');
};
