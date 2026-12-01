/**
 * The pictures in a post's body (sjs-ops planning/BLOG.md).
 *
 * A body links a picture as Markdown, `![alt](/assets/<rendition id>)`, and
 * the renderer shows only that shape (`post-markdown.ts`), so a reader's
 * browser never fetches a URL someone pasted. `/assets/<id>` in turn serves
 * only a rendition a public reference points at. A `post_images` row is that
 * reference: picking a picture here draws a rendition of it and records the
 * row, which also keeps the rendition from being pruned as unused.
 *
 * A link to a rendition nothing public points at shows nothing to a reader.
 * `hiddenImages` finds those, so the editor can say so before publishing.
 */

import { and, eq } from 'drizzle-orm';
import { dbDirect as db, queryRawDirect, sql } from '#lib/server/db/index.ts';
import { media_items, media_renditions, post_images } from '#lib/server/db/schema.ts';
import { renditionUrl, type Crop, type MediaSlotSpec } from '#lib/media-library.ts';
import { slotRendition } from '#lib/server/media/slots.ts';
import { deleteUnusedRenditions } from '#lib/server/media/renditions.ts';
import { publicRenditionCondition } from '#lib/server/media/references.ts';
import { PostError } from './posts';
import { bodyImageIds } from './image-links';

/** A body picture is drawn whole unless cropped, at most this wide or tall. */
export const POST_IMAGE_SPEC: MediaSlotSpec = { label: 'Picture', kind: 'photo', maxEdge: 1600 };

export interface PostImage {
	renditionId: string;
	url: string;
	width: number;
	height: number;
	/** What to paste into the body: the item's label as alt text. */
	markdown: string;
}

/** Alt text off an item's label: no brackets, which would end the Markdown. */
function altText(label: string | null): string {
	return (label ?? '').replace(/[[\]\s]+/g, ' ').trim();
}

export function imageMarkdown(renditionId: string, label: string | null): string {
	return `![${altText(label)}](${renditionUrl(renditionId)})`;
}

/** The pictures recorded for a post, oldest first. */
export async function listPostImages(postId: number): Promise<PostImage[]> {
	const rows = await db
		.select({
			renditionId: post_images.rendition_id,
			width: media_renditions.width,
			height: media_renditions.height,
			label: media_items.label
		})
		.from(post_images)
		.innerJoin(media_renditions, eq(media_renditions.id, post_images.rendition_id))
		.innerJoin(media_items, eq(media_items.id, media_renditions.item_id))
		.where(eq(post_images.post_id, postId))
		.orderBy(post_images.date_created, post_images.id);
	return rows.map((r) => ({
		renditionId: r.renditionId,
		url: renditionUrl(r.renditionId)!,
		width: r.width,
		height: r.height,
		markdown: imageMarkdown(r.renditionId, r.label)
	}));
}

/**
 * Draw a picture from the profile's library for a post's body and record it.
 * The caller has checked that the post is this profile's.
 */
export async function addPostImage(
	postId: number,
	profileId: number,
	itemId: number,
	crop: Crop | null
): Promise<PostImage> {
	const item = await db.query.media_items.findFirst({
		where: and(eq(media_items.id, itemId), eq(media_items.profile_id, profileId))
	});
	if (!item) throw new PostError("That image is not in this profile's library.", 404);
	const renditionId = await slotRendition(item, POST_IMAGE_SPEC, crop);
	await db
		.insert(post_images)
		.values({ post_id: postId, rendition_id: renditionId })
		.onConflictDoNothing();
	const rendition = await db.query.media_renditions.findFirst({
		where: eq(media_renditions.id, renditionId),
		columns: { width: true, height: true }
	});
	return {
		renditionId,
		url: renditionUrl(renditionId)!,
		width: rendition?.width ?? 0,
		height: rendition?.height ?? 0,
		markdown: imageMarkdown(renditionId, item.label)
	};
}

/**
 * Forget a picture for a post. The rendition goes too when nothing else
 * points at it; the item stays in the library. A body that still links it
 * then shows nothing there, which `hiddenImages` reports.
 */
export async function removePostImage(postId: number, renditionId: string): Promise<boolean> {
	const removed = await db
		.delete(post_images)
		.where(and(eq(post_images.post_id, postId), eq(post_images.rendition_id, renditionId)))
		.returning({ id: post_images.id });
	if (removed.length) await deleteUnusedRenditions([renditionId]);
	return removed.length > 0;
}

/** The pictures a body links that a reader would not see: nothing public points at them. */
export async function hiddenImages(content: string | null): Promise<string[]> {
	const ids = bodyImageIds(content);
	if (!ids.length) return [];
	const list = sql.join(
		ids.map((id) => sql`(${id}::uuid)`),
		sql`, `
	);
	const rows = await queryRawDirect<{ id: string; is_public: boolean }>(sql`
		SELECT v.id::text AS id, ${publicRenditionCondition(sql`v.id`)} AS is_public
		  FROM (VALUES ${list}) AS v(id)
	`);
	const visible = new Set(rows.filter((r) => r.is_public).map((r) => r.id));
	return ids.filter((id) => !visible.has(id));
}

/** A crop from a form field, as JSON; null when absent or not one. Clamped where it is drawn. */
export function parseCropField(raw: FormDataEntryValue | null): Crop | null {
	if (typeof raw !== 'string' || !raw) return null;
	try {
		const { x, y, w, h } = JSON.parse(raw) as Record<string, unknown>;
		return [x, y, w, h].every((n) => typeof n === 'number' && Number.isFinite(n))
			? ({ x, y, w, h } as Crop)
			: null;
	} catch {
		return null;
	}
}
