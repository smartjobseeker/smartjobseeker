import { error } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { currentSecurityTxt } from '#lib/server/site/security-txt.ts';

export const GET: RequestHandler = async () => {
	const body = currentSecurityTxt();
	if (!body) error(404, 'Not found');
	return new Response(body, {
		headers: { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'max-age=3600' }
	});
};
