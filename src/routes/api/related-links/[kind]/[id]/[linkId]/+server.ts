/**
 * One related link.
 *
 *   PATCH  /api/related-links/[kind]/[id]/[linkId]   — change it: { url, note }
 *   DELETE /api/related-links/[kind]/[id]/[linkId]   — remove it
 *
 * Asked through the entry it belongs to, so the ownership check is the entry's
 * and a link id from anywhere else finds nothing.
 */
import { error, json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { parseIntParam, requireAuth } from '#lib/server/utils/api-helpers.ts';
import { requireRowActor } from '#lib/server/profile/write-http.ts';
import {
	deleteLink,
	parseLinkInput,
	parseLinkSubjectKind,
	updateLink
} from '#lib/server/profile/related-links.ts';

export const PATCH: RequestHandler = async ({ params, request, locals }) => {
	const user = requireAuth(locals);
	const kind = parseLinkSubjectKind(params.kind);
	if (!kind) error(400, 'Unknown entry type');
	const id = parseIntParam(params.id, 'entry');
	const linkId = parseIntParam(params.linkId, 'link');
	await requireRowActor(kind, id, user.id);

	const input = parseLinkInput(await request.json().catch(() => null));
	if (!input.ok) error(400, input.error);

	const link = await updateLink(kind, id, linkId, input);
	if (!link) error(404, 'Link not found');
	return json({ link });
};

export const DELETE: RequestHandler = async ({ params, locals }) => {
	const user = requireAuth(locals);
	const kind = parseLinkSubjectKind(params.kind);
	if (!kind) error(400, 'Unknown entry type');
	const id = parseIntParam(params.id, 'entry');
	const linkId = parseIntParam(params.linkId, 'link');
	await requireRowActor(kind, id, user.id);

	if (!(await deleteLink(kind, id, linkId))) error(404, 'Link not found');
	return json({ success: true });
};
