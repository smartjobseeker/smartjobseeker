/**
 * A project's screenshots (sjs-ops planning/PROJECT-GALLERY.md), for a side
 * project or a role's project. Every answer is the gallery as it now stands,
 * `{ images }`, the first of them the cover.
 *
 * - GET: the gallery.
 * - POST a file: it goes into the media library and at the end of the gallery.
 * - PUT `{ itemId, crop? }`: put a picture already in the library at the end.
 * - PATCH `{ order: renditionId[] }`: put the gallery in that order.
 * - DELETE `?rendition=<id>`: take one out. It stays in the library.
 *
 * A static segment, so SvelteKit picks it over the `[field]` slot route.
 */

import { json, error } from '@sveltejs/kit';
import { consumeUploadQuota, uploadLimitResponse } from '#lib/server/middleware/rate-limit.ts';
import type { RequestHandler } from './$types';
import { requireAuth, parseIntParam } from '#lib/server/utils/api-helpers.ts';
import { validateEntityOwnership } from '#lib/server/uploads/entity-media.ts';
import {
	addItemToGallery,
	addUploadToGallery,
	isGalleryEntityType,
	listGallery,
	removeFromGallery,
	reorderGallery
} from '#lib/server/media/gallery.ts';
import { SlotError } from '#lib/server/media/slots.ts';
import { MediaUploadError } from '#lib/server/media/originals.ts';
import type { Crop, GalleryEntityType, ProjectImageView } from '#lib/media-library.ts';

function parseCrop(value: unknown): Crop | null {
	if (!value || typeof value !== 'object') return null;
	const { x, y, w, h } = value as Record<string, unknown>;
	return [x, y, w, h].every((n) => typeof n === 'number' && Number.isFinite(n))
		? { x: x as number, y: y as number, w: w as number, h: h as number }
		: null;
}

async function guard(params: Record<string, string>, userId: string) {
	const { entityType } = params;
	const entityId = parseIntParam(params.entityId, 'entity');
	if (!isGalleryEntityType(entityType)) error(400, 'Only a project has screenshots');
	if (!(await validateEntityOwnership(entityType, entityId, userId))) error(403, 'Access denied');
	return { entityType: entityType as GalleryEntityType, entityId };
}

/** The gallery after a change, or the change's own reason it could not be made. */
async function answer(change: () => Promise<ProjectImageView[]>) {
	try {
		return json({ images: await change() });
	} catch (e) {
		if (e instanceof MediaUploadError) error(400, e.message);
		if (e instanceof SlotError) error(e.status, e.message);
		throw e;
	}
}

export const GET: RequestHandler = async ({ params, locals }) => {
	const user = requireAuth(locals);
	const { entityType, entityId } = await guard(params, user.id);
	return json({ images: await listGallery(entityType, entityId) });
};

export const POST: RequestHandler = async ({ params, request, locals }) => {
	const user = requireAuth(locals);
	const { entityType, entityId } = await guard(params, user.id);
	const file = (await request.formData()).get('file');
	if (!(file instanceof File) || file.size === 0) error(400, 'No file provided');
	const wait = await consumeUploadQuota(user.id);
	if (wait !== null) return uploadLimitResponse(wait);
	return answer(() => addUploadToGallery(entityType, entityId, file));
};

export const PUT: RequestHandler = async ({ params, request, locals }) => {
	const user = requireAuth(locals);
	const { entityType, entityId } = await guard(params, user.id);
	const body = (await request.json().catch(() => null)) as Record<string, unknown> | null;
	const itemId = Number(body?.itemId);
	if (!Number.isInteger(itemId) || itemId <= 0) error(400, 'Choose an image');
	return answer(() => addItemToGallery(entityType, entityId, itemId, parseCrop(body?.crop)));
};

export const PATCH: RequestHandler = async ({ params, request, locals }) => {
	const user = requireAuth(locals);
	const { entityType, entityId } = await guard(params, user.id);
	const body = (await request.json().catch(() => null)) as Record<string, unknown> | null;
	const order = body?.order;
	if (!Array.isArray(order) || !order.every((id) => typeof id === 'string')) {
		error(400, 'Give the order as a list of picture ids');
	}
	return answer(() => reorderGallery(entityType, entityId, order as string[]));
};

export const DELETE: RequestHandler = async ({ params, url, locals }) => {
	const user = requireAuth(locals);
	const { entityType, entityId } = await guard(params, user.id);
	const renditionId = url.searchParams.get('rendition');
	if (!renditionId) error(400, 'Which picture?');
	return answer(() => removeFromGallery(entityType, entityId, renditionId));
};
