/**
 * A project's screenshots: an ordered list of library pictures, the first of
 * them its cover (sjs-ops planning/PROJECT-GALLERY.md).
 *
 * A gallery is to a slot what a list is to a field. Adding a picture draws a
 * whole-frame rendition of a library item (`slotRendition`, as a slot does)
 * and records a `project_images` row, which is also what makes the rendition
 * public. Removing one lets the rendition go when nothing else uses it; the
 * item stays in the library either way.
 *
 * Callers check that the user owns the project; this checks that a picture
 * comes from the same profile's library.
 */

import { and, asc, eq, max } from 'drizzle-orm';
import { dbDirect as db } from '#lib/server/db/index.ts';
import {
	media_items,
	media_renditions,
	project_images,
	side_projects,
	work_experience_projects
} from '#lib/server/db/schema.ts';
import {
	GALLERY_ENTITY_TYPES,
	PROJECT_IMAGE_SPEC,
	renditionUrl,
	type Crop,
	type GalleryEntityType,
	type ProjectImageView
} from '#lib/media-library.ts';
import { createMediaItem } from './items';
import { deleteUnusedRenditions } from './renditions';
import { entityProfileId, resolveEntitySlot, slotRendition, SlotError } from './slots';

export function isGalleryEntityType(value: string): value is GalleryEntityType {
	return (GALLERY_ENTITY_TYPES as readonly string[]).includes(value);
}

function projectColumn(entityType: GalleryEntityType) {
	return entityType === 'side_project'
		? project_images.side_project_id
		: project_images.work_experience_project_id;
}

function projectValues(entityType: GalleryEntityType, entityId: number) {
	return entityType === 'side_project'
		? { side_project_id: entityId }
		: { work_experience_project_id: entityId };
}

/** The profile a project belongs to, whose library its pictures come from. */
async function projectProfileId(entityType: GalleryEntityType, entityId: number): Promise<number> {
	// The logo slot knows how to reach either kind of project's profile.
	const slot = resolveEntitySlot(entityType, 'logo');
	const profileId = slot ? await entityProfileId(slot, entityId) : null;
	if (!profileId) throw new SlotError('Not found', 404);
	return profileId;
}

/** A project's screenshots, in order: the first is its cover. */
export async function listGallery(
	entityType: GalleryEntityType,
	entityId: number
): Promise<ProjectImageView[]> {
	const rows = await db
		.select({
			renditionId: project_images.rendition_id,
			width: media_renditions.width,
			height: media_renditions.height,
			label: media_items.label
		})
		.from(project_images)
		.innerJoin(media_renditions, eq(media_renditions.id, project_images.rendition_id))
		.innerJoin(media_items, eq(media_items.id, media_renditions.item_id))
		.where(eq(projectColumn(entityType), entityId))
		.orderBy(asc(project_images.sort), asc(project_images.id));
	return rows.map((row) => ({
		renditionId: row.renditionId,
		url: renditionUrl(row.renditionId)!,
		width: row.width,
		height: row.height,
		alt: row.label?.trim() ?? ''
	}));
}

/**
 * One picture on a project as the agent tools see it: which library item it
 * was drawn from and with what crop, which is what it takes to draw it again
 * when a removal or a new logo is undone.
 */
export interface ProjectPicture {
	renditionId: string;
	itemId: number;
	/** The library item's label: its name to the applicant and its alt text. */
	name: string;
	crop: Crop;
	width: number;
	height: number;
}

// A function rather than a constant, so importing this module reads no
// schema column: the capability registry imports it, and the registry's tests
// mock the schema with only the tables they use.
const pictureColumns = () => ({
	renditionId: media_renditions.id,
	itemId: media_items.id,
	label: media_items.label,
	x: media_renditions.crop_x,
	y: media_renditions.crop_y,
	w: media_renditions.crop_w,
	h: media_renditions.crop_h,
	width: media_renditions.width,
	height: media_renditions.height
});

function toPicture(row: {
	renditionId: string;
	itemId: number;
	label: string | null;
	x: number;
	y: number;
	w: number;
	h: number;
	width: number;
	height: number;
}): ProjectPicture {
	return {
		renditionId: row.renditionId,
		itemId: row.itemId,
		name: row.label?.trim() || `Image ${row.itemId}`,
		crop: { x: row.x, y: row.y, w: row.w, h: row.h },
		width: row.width,
		height: row.height
	};
}

/** A project's screenshots in order, with the item and crop each came from. */
export async function galleryPictures(
	entityType: GalleryEntityType,
	entityId: number
): Promise<ProjectPicture[]> {
	const rows = await db
		.select(pictureColumns())
		.from(project_images)
		.innerJoin(media_renditions, eq(media_renditions.id, project_images.rendition_id))
		.innerJoin(media_items, eq(media_items.id, media_renditions.item_id))
		.where(eq(projectColumn(entityType), entityId))
		.orderBy(asc(project_images.sort), asc(project_images.id));
	return rows.map(toPicture);
}

/** A project's logo, with the item and crop it came from, or null for none. */
export async function projectLogo(
	entityType: GalleryEntityType,
	entityId: number
): Promise<ProjectPicture | null> {
	const table = entityType === 'side_project' ? side_projects : work_experience_projects;
	const [row] = await db
		.select(pictureColumns())
		.from(table)
		.innerJoin(media_renditions, eq(media_renditions.id, table.logo_id))
		.innerJoin(media_items, eq(media_items.id, media_renditions.item_id))
		.where(eq(table.id, entityId));
	return row ? toPicture(row) : null;
}

/**
 * Put a library item at the end of a project's gallery, whole or cropped. The
 * same picture with the same crop already there stays where it is.
 */
export async function addItemToGallery(
	entityType: GalleryEntityType,
	entityId: number,
	itemId: number,
	crop?: Crop | null
): Promise<ProjectImageView[]> {
	const profileId = await projectProfileId(entityType, entityId);
	const item = await db.query.media_items.findFirst({
		where: and(eq(media_items.id, itemId), eq(media_items.profile_id, profileId))
	});
	if (!item) throw new SlotError("That image is not in this profile's library.", 404);

	const renditionId = await slotRendition(item, PROJECT_IMAGE_SPEC, crop);
	const [last] = await db
		.select({ sort: max(project_images.sort) })
		.from(project_images)
		.where(eq(projectColumn(entityType), entityId));
	await db
		.insert(project_images)
		.values({
			...projectValues(entityType, entityId),
			rendition_id: renditionId,
			sort: (last?.sort ?? -1) + 1
		})
		.onConflictDoNothing();
	return listGallery(entityType, entityId);
}

/** Put an uploaded file in the library and at the end of a project's gallery. */
export async function addUploadToGallery(
	entityType: GalleryEntityType,
	entityId: number,
	file: File
): Promise<ProjectImageView[]> {
	const profileId = await projectProfileId(entityType, entityId);
	const item = await createMediaItem({
		profileId,
		kind: PROJECT_IMAGE_SPEC.kind,
		label: null,
		filename: file.name,
		bytes: Buffer.from(await file.arrayBuffer())
	});
	return addItemToGallery(entityType, entityId, item.id);
}

/** Take a picture out of a project's gallery. The item stays in the library. */
export async function removeFromGallery(
	entityType: GalleryEntityType,
	entityId: number,
	renditionId: string
): Promise<ProjectImageView[]> {
	const removed = await db
		.delete(project_images)
		.where(
			and(eq(projectColumn(entityType), entityId), eq(project_images.rendition_id, renditionId))
		)
		.returning({ id: project_images.id });
	if (removed.length > 0) await deleteUnusedRenditions([renditionId]);
	return listGallery(entityType, entityId);
}

/**
 * Put a project's screenshots in the order given, by rendition id. One the
 * list leaves out keeps its place after the ones it names, so a gallery that
 * grew in another tab loses nothing.
 */
export async function reorderGallery(
	entityType: GalleryEntityType,
	entityId: number,
	renditionIds: string[]
): Promise<ProjectImageView[]> {
	const current = await listGallery(entityType, entityId);
	const named = renditionIds.filter((id) => current.some((image) => image.renditionId === id));
	const rest = current.map((image) => image.renditionId).filter((id) => !named.includes(id));
	const order = [...new Set([...named, ...rest])];
	await db.transaction(async (tx) => {
		for (const [sort, renditionId] of order.entries()) {
			await tx
				.update(project_images)
				.set({ sort })
				.where(
					and(eq(projectColumn(entityType), entityId), eq(project_images.rendition_id, renditionId))
				);
		}
	});
	return listGallery(entityType, entityId);
}
