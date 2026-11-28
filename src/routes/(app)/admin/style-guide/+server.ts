import { redirect } from '@sveltejs/kit';
import type { RequestHandler } from './$types';

/**
 * The style guide became the Design page (brand, media and components) on
 * 2026-11-28. Kept so a bookmark still lands somewhere.
 */
export const GET: RequestHandler = () => {
	redirect(301, '/admin/design');
};
