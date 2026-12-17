/**
 * An entry's related links: pages about a role or project that are not its own
 * site (see `related_links` in schema.ts).
 *
 *   GET  /api/related-links/[kind]/[id]   — the entry's links
 *   POST /api/related-links/[kind]/[id]   — add one: { url, note }
 *   PUT  /api/related-links/[kind]/[id]   — put them in order: { order: [linkId, …] }
 *
 * `kind` is `work_experience`, `work_experience_project` or `side_project`.
 */
import { error, json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { parseIntParam, requireAuth } from '#lib/server/utils/api-helpers.ts';
import { requireRowActor } from '#lib/server/profile/write-http.ts';
import {
	addLink,
	linksFor,
	parseLinkInput,
	parseLinkOrder,
	parseLinkSubjectKind,
	reorderLinks
} from '#lib/server/profile/related-links.ts';

export const GET: RequestHandler = async ({ params, locals }) => {
	const user = requireAuth(locals);
	const kind = parseLinkSubjectKind(params.kind);
	if (!kind) error(400, 'Unknown entry type');
	const id = parseIntParam(params.id, 'entry');
	await requireRowActor(kind, id, user.id);

	return json({ links: await linksFor(kind, id) });
};

export const POST: RequestHandler = async ({ params, request, locals }) => {
	const user = requireAuth(locals);
	const kind = parseLinkSubjectKind(params.kind);
	if (!kind) error(400, 'Unknown entry type');
	const id = parseIntParam(params.id, 'entry');
	const actor = await requireRowActor(kind, id, user.id);

	const input = parseLinkInput(await request.json().catch(() => null));
	if (!input.ok) error(400, input.error);

	const link = await addLink(actor.profileId, kind, id, input);
	return json({ link });
};

export const PUT: RequestHandler = async ({ params, request, locals }) => {
	const user = requireAuth(locals);
	const kind = parseLinkSubjectKind(params.kind);
	if (!kind) error(400, 'Unknown entry type');
	const id = parseIntParam(params.id, 'entry');
	await requireRowActor(kind, id, user.id);

	const current = await linksFor(kind, id);
	const parsed = parseLinkOrder(
		await request.json().catch(() => null),
		current.map((link) => link.id)
	);
	if (!parsed.ok) error(parsed.status, parsed.error);

	return json({ links: await reorderLinks(kind, id, parsed.order) });
};
