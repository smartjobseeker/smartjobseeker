/**
 * A project's pictures, changed by an agent: its screenshots and its logo
 * (sjs-ops planning/PROJECT-GALLERY-MCP.md).
 *
 * Four verbs for each kind of project, side projects and a role's projects:
 *
 * - `add_<project>_screenshot` puts a library picture at the end of the
 *   gallery. Nothing is replaced, so it is Tier 1 like any add.
 * - `remove_<project>_screenshot` takes one off. Always a request: it comes
 *   off the project's portfolio page, and when it was the cover the next one
 *   becomes the cover.
 * - `reorder_<project>_screenshots` sets the order, and with it the cover,
 *   which is the first. Always a request, like every reorder (`tiers.ts`).
 * - `set_<project>_logo` sets or clears the logo. Direct when there is none
 *   yet, a request when it would replace or clear one.
 *
 * The pictures themselves come from the applicant's media library. An agent
 * puts a new one there with `request_image_upload` and names it by the id the
 * upload returns, or finds one already there with `list_media`.
 *
 * ## Why only over MCP
 *
 * The same reasons as `reorder-capabilities.ts`: in the app this is a drag or
 * a button on the project's own page, and no chat page is offered these verbs.
 * They are in `CAPABILITIES`, for the approval page, the history and its undo,
 * and reach MCP through their targeting in `mcp/entities.ts`.
 *
 * ## Undo
 *
 * Every verb has one. A removed screenshot or a replaced logo is drawn again
 * from its library item with the crop it had, so the undo works for as long as
 * the picture is still in the library; the rendition itself may be a new one,
 * since an unused rendition is let go when it comes off.
 */

import {
	addItemToGallery,
	galleryPictures,
	projectLogo,
	removeFromGallery,
	reorderGallery,
	type ProjectPicture
} from '#lib/server/media/gallery.ts';
import { listMediaItems } from '#lib/server/media/items.ts';
import { assignEntitySlot, clearEntitySlot, resolveEntitySlot } from '#lib/server/media/slots.ts';
import { PROFILE_RESOURCES } from '#lib/server/profile/resources.ts';
import {
	itemPreviewUrl,
	renditionUrl,
	type Crop,
	type GalleryEntityType
} from '#lib/media-library.ts';
import type { ChangePicture } from '#lib/utils/change-analysis.ts';
import { PROFILE_CAPABILITIES } from './profile-capabilities';
import type { CapabilityDef, CapabilityTarget, ProposedChange } from './capabilities';

export const PROJECT_IMAGE_SECTIONS = [
	'side_project',
	'work_experience_project'
] as const satisfies readonly GalleryEntityType[];
type ProjectSection = (typeof PROJECT_IMAGE_SECTIONS)[number];

export type ProjectImageCapability =
	| `add_${ProjectSection}_screenshot`
	| `remove_${ProjectSection}_screenshot`
	| `reorder_${ProjectSection}_screenshots`
	| `set_${ProjectSection}_logo`;

export const PROJECT_IMAGE_CAPABILITY_NAMES: ProjectImageCapability[] =
	PROJECT_IMAGE_SECTIONS.flatMap((section) => [
		`add_${section}_screenshot` as const,
		`remove_${section}_screenshot` as const,
		`reorder_${section}_screenshots` as const,
		`set_${section}_logo` as const
	]);

export function isProjectImageCapability(name: string): name is ProjectImageCapability {
	return (PROJECT_IMAGE_CAPABILITY_NAMES as string[]).includes(name);
}

/** The project kind a verb acts on. */
export function sectionForProjectImageCapability(name: ProjectImageCapability): ProjectSection {
	return name.includes('work_experience_project') ? 'work_experience_project' : 'side_project';
}

/** The verbs that wait for the applicant whatever the project holds. */
export function projectImageAlwaysAsks(name: string): boolean {
	return (
		isProjectImageCapability(name) && (name.startsWith('remove_') || name.startsWith('reorder_'))
	);
}

/** Where `current` carries the pictures and the library. Not fields. */
const PICTURES = 'pictures';
const LOGO = 'logo';
const LIBRARY = 'library';

interface LibraryEntry {
	id: number;
	name: string;
}

/** A picture as a before-image keeps it: enough to name it and draw it again. */
interface RecordedPicture {
	image_id: string;
	media_id: number;
	name: string;
	crop: Crop;
}

function recorded(picture: ProjectPicture): RecordedPicture {
	return {
		image_id: picture.renditionId,
		media_id: picture.itemId,
		name: picture.name,
		crop: picture.crop
	};
}

function picturesOf(current: Record<string, unknown>): ProjectPicture[] {
	return (current[PICTURES] ?? []) as ProjectPicture[];
}

function libraryOf(current: Record<string, unknown>): LibraryEntry[] {
	return (current[LIBRARY] ?? []) as LibraryEntry[];
}

function nameIn(current: Record<string, unknown>, mediaId: unknown): string {
	return (
		libraryOf(current).find((entry) => entry.id === mediaId)?.name ?? `Library picture ${mediaId}`
	);
}

function notInLibrary(mediaId: unknown): string {
	return (
		`There is no picture ${String(mediaId)} in their media library. Call list_media for the ` +
		`ids, or request_image_upload to put a new one there.`
	);
}

/** Names in order, the first marked as the cover, for a card. */
function namedList(order: unknown, names: Record<string, string>): string {
	const ids = Array.isArray(order) ? (order as string[]) : [];
	if (ids.length === 0) return '—';
	return ids.map((id, i) => `${names[id] ?? 'Screenshot'}${i === 0 ? ' (cover)' : ''}`).join(', ');
}

function namesOf(pictures: ProjectPicture[]): Record<string, string> {
	return Object.fromEntries(pictures.map((picture) => [picture.renditionId, picture.name]));
}

/**
 * A recorded picture as a card shows it.
 *
 * Drawn from its library item where the record names one, because that outlasts
 * the rendition: a screenshot taken off lets its rendition go, and the change
 * that took it off is still in the history. An older record names only the
 * rendition, and is drawn from that while it lasts.
 */
function shown(name: string, mediaId: unknown, imageId: unknown): ChangePicture | null {
	if (typeof mediaId === 'number') {
		return { name, thumb: itemPreviewUrl(mediaId, 360), full: itemPreviewUrl(mediaId, 2000) };
	}
	const url = renditionUrl(typeof imageId === 'string' ? imageId : null);
	return url ? { name, thumb: url, full: url } : null;
}

/** A recorded order as pictures, the first the cover, and `changed` where it says. */
function shownOrder(
	order: string[],
	previous: Record<string, unknown>,
	changed: (id: string) => boolean = () => false
): ChangePicture[] {
	const names = (previous.names ?? {}) as Record<string, string>;
	const items = (previous.items ?? {}) as Record<string, number>;
	return order.flatMap((id, i) => {
		const picture = shown(names[id] ?? 'Screenshot', items[id], id);
		return picture ? [{ ...picture, cover: i === 0, changed: changed(id) }] : [];
	});
}

/** The order a before-image records, with the library picture behind each screenshot. */
function orderImage(pictures: ProjectPicture[]) {
	return {
		order: pictures.map((picture) => picture.renditionId),
		names: namesOf(pictures),
		items: Object.fromEntries(pictures.map((picture) => [picture.renditionId, picture.itemId]))
	};
}

/**
 * A recorded order in today's image ids.
 *
 * A screenshot taken off and put back by an undo is drawn again, and may come
 * back under a new id. Matched by id first, then by the library picture it was
 * drawn from, so an older change's undo still finds it. One that is gone from
 * the project is left out, and the rest keep their recorded order.
 */
function orderNow(previous: Record<string, unknown>, now: ProjectPicture[]): string[] {
	const order = Array.isArray(previous.order) ? (previous.order as string[]) : [];
	const items = (previous.items ?? {}) as Record<string, number>;
	const taken = new Set<string>();
	const result: string[] = [];
	for (const id of order) {
		const match =
			now.find((picture) => picture.renditionId === id && !taken.has(id)) ??
			now.find(
				(picture) =>
					items[id] !== undefined &&
					picture.itemId === items[id] &&
					!taken.has(picture.renditionId) &&
					!order.includes(picture.renditionId)
			);
		if (match) {
			taken.add(match.renditionId);
			result.push(match.renditionId);
		}
	}
	return result;
}

function projectImageCapabilities(
	section: ProjectSection
): Record<ProjectImageCapability, CapabilityDef> {
	const resource = PROFILE_RESOURCES[section];
	const editor = PROFILE_CAPABILITIES[`edit_${section}`];
	const noun = resource.label;

	// Prefixed with the section, as every profile field is: one name over two
	// kinds of project would let a value meant for one land on the other.
	const SCREENSHOT_MEDIA = `${section}.screenshot_media_id`;
	const SCREENSHOT_IMAGE = `${section}.screenshot_image_id`;
	const SCREENSHOT_ORDER = `${section}.screenshot_order`;
	const LOGO_MEDIA = `${section}.logo_media_id`;

	// What every verb shares: the project named by id, owned as its edit verb
	// owns it, and read as its pictures and the library they come from.
	const base = {
		// No page offers these to the chat; MCP names the project through
		// `entities.ts`, which never asks this.
		resolve: async () => null,
		authorize: editor.authorize,
		current: async (t: CapabilityTarget, actor: { profileId: number }) => {
			const [pictures, logo, library] = await Promise.all([
				galleryPictures(section, t.id),
				projectLogo(section, t.id),
				listMediaItems(actor.profileId)
			]);
			return {
				[SCREENSHOT_ORDER]: pictures.map((picture) => picture.renditionId),
				[LOGO_MEDIA]: logo?.itemId ?? null,
				[PICTURES]: pictures,
				[LOGO]: logo,
				[LIBRARY]: library.map((item) => ({
					id: item.id,
					name: item.label?.trim() || `Image ${item.id}`
				}))
			};
		}
	};

	const add: CapabilityDef = {
		...base,
		title: `Add a screenshot to this ${noun}`,
		fields: { [SCREENSHOT_MEDIA]: 'int' },
		requiredFields: [SCREENSHOT_MEDIA],

		contract: `Add a picture from their media library to this ${noun}'s screenshots. It goes at
the end; the first screenshot is the project's cover, so this becomes the cover
only when there are none yet. The screenshots show on the project's page of
their portfolio site.

"${SCREENSHOT_MEDIA}" is the picture's id from list_media, or the one
request_image_upload's upload returned. The whole picture is shown, uncropped.
Its name in the library is its description for screen readers.`,

		validate: (fields, current) => {
			const mediaId = fields[SCREENSHOT_MEDIA];
			if (typeof mediaId !== 'number') {
				return {
					ok: false,
					error: `${SCREENSHOT_MEDIA} is required: a picture id from list_media.`
				};
			}
			if (!libraryOf(current).some((entry) => entry.id === mediaId)) {
				return { ok: false, error: notInLibrary(mediaId) };
			}
			if (picturesOf(current).some((picture) => picture.itemId === mediaId)) {
				return {
					ok: false,
					error: `That picture is already one of this ${noun}'s screenshots.`
				};
			}
			return { ok: true };
		},

		beforeImage: async (_t, current, _actor, fields) => {
			return {
				...orderImage(picturesOf(current)),
				adding: {
					media_id: fields[SCREENSHOT_MEDIA],
					name: nameIn(current, fields[SCREENSHOT_MEDIA])
				}
			};
		},
		guardedKeys: [],

		describeChanges: (_fields, previous): ProposedChange[] => {
			const names = (previous.names ?? {}) as Record<string, string>;
			const adding = (previous.adding ?? {}) as { name?: string; media_id?: number };
			const order = Array.isArray(previous.order) ? (previous.order as string[]) : [];
			const before = shownOrder(order, previous);
			const added = shown(adding.name ?? 'New screenshot', adding.media_id, null);
			return [
				{
					field: SCREENSHOT_MEDIA,
					label: 'Screenshots',
					from: namedList(order, names),
					to: namedList([...order, '+'], { ...names, '+': adding.name ?? 'New screenshot' }),
					pictures: {
						from: before,
						to: added
							? [...before, { ...added, cover: before.length === 0, changed: true }]
							: before
					}
				}
			];
		},

		apply: async (t, fields) => {
			await addItemToGallery(section, t.id, fields[SCREENSHOT_MEDIA] as number);
		},

		/** Take off what this add put on: its picture, where the gallery did not have it before. */
		revert: async (t, previous) => {
			const mediaId = (previous.adding as { media_id?: number } | undefined)?.media_id;
			const before = new Set(Array.isArray(previous.order) ? (previous.order as string[]) : []);
			const added = (await galleryPictures(section, t.id)).filter(
				(picture) => picture.itemId === mediaId && !before.has(picture.renditionId)
			);
			if (added.length === 0) throw new Error(`That screenshot is no longer on this ${noun}.`);
			for (const picture of added) await removeFromGallery(section, t.id, picture.renditionId);
		}
	};

	const remove: CapabilityDef = {
		...base,
		title: `Remove a screenshot from this ${noun}`,
		fields: { [SCREENSHOT_IMAGE]: 'string' },
		requiredFields: [SCREENSHOT_IMAGE],
		tierFor: () => ({
			tier: 2,
			reason: 'Removing a screenshot takes it off the project and its portfolio page.'
		}),

		contract: `Take one screenshot off this ${noun}. The picture stays in their media library.
If it was the first, the next one becomes the cover.

"${SCREENSHOT_IMAGE}" is the screenshot's "image_id" from read_profile_section.
It always waits for their approval, and they can undo it afterwards.`,

		validate: (fields, current) => {
			const imageId = fields[SCREENSHOT_IMAGE];
			if (!picturesOf(current).some((picture) => picture.renditionId === imageId)) {
				return {
					ok: false,
					error:
						`This ${noun} has no screenshot ${String(imageId)}. Call read_profile_section ` +
						`for its screenshots' image ids.`
				};
			}
			return { ok: true };
		},

		beforeImage: async (_t, current, _actor, fields) => {
			const pictures = picturesOf(current);
			const removed = pictures.find((picture) => picture.renditionId === fields[SCREENSHOT_IMAGE]);
			return { ...orderImage(pictures), removed: removed ? recorded(removed) : null };
		},
		guardedKeys: [],

		describeChanges: (_fields, previous): ProposedChange[] => {
			const names = (previous.names ?? {}) as Record<string, string>;
			const order = Array.isArray(previous.order) ? (previous.order as string[]) : [];
			const removed = previous.removed as RecordedPicture | null;
			const after = order.filter((id) => id !== removed?.image_id);
			// The removed one by its own record, which names its library item
			// whatever the order's record does.
			const items = removed
				? { ...((previous.items ?? {}) as object), [removed.image_id]: removed.media_id }
				: previous.items;
			const withRemoved = { ...previous, items };
			return [
				{
					field: SCREENSHOT_IMAGE,
					label: 'Screenshots',
					from: namedList(order, names),
					to: namedList(after, names),
					pictures: {
						from: shownOrder(order, withRemoved, (id) => id === removed?.image_id),
						to: shownOrder(after, withRemoved)
					}
				}
			];
		},

		apply: async (t, fields) => {
			await removeFromGallery(section, t.id, fields[SCREENSHOT_IMAGE] as string);
		},

		/** Draw it again from its library item, and put it back where it was. */
		revert: async (t, previous) => {
			const removed = previous.removed as RecordedPicture | null;
			if (!removed) throw new Error('Which screenshot was removed was not recorded.');
			const now = await galleryPictures(section, t.id);
			if (now.some((picture) => picture.itemId === removed.media_id)) {
				throw new Error(`That screenshot is already back on this ${noun}.`);
			}
			await addItemToGallery(section, t.id, removed.media_id, removed.crop);
			await reorderGallery(section, t.id, orderNow(previous, await galleryPictures(section, t.id)));
		}
	};

	const reorder: CapabilityDef = {
		...base,
		title: `Reorder this ${noun}'s screenshots`,
		fields: { [SCREENSHOT_ORDER]: 'stringArray' },
		requiredFields: [SCREENSHOT_ORDER],
		tierFor: () => ({
			tier: 2,
			reason:
				"Reordering changes which screenshot is the project's cover, and in what order the rest show."
		}),

		contract: `Put this ${noun}'s screenshots in a new order. The first is the project's cover:
it leads the project's page on their portfolio site and stands for the project
in their lists. To make one the cover, move it to the front.

"${SCREENSHOT_ORDER}" is every screenshot's "image_id" from read_profile_section,
each once, in the new order. Propose it only when they have asked for it: the
order is theirs. It always waits for their approval, and they can undo it.`,

		validate: (fields, current) => {
			const order = fields[SCREENSHOT_ORDER];
			if (!Array.isArray(order) || order.length === 0) {
				return { ok: false, error: `${SCREENSHOT_ORDER} is required: the image ids, in order.` };
			}
			const ids = picturesOf(current).map((picture) => picture.renditionId);
			const listed = new Set<string>();
			for (const id of order as string[]) {
				if (listed.has(id)) return { ok: false, error: `Screenshot ${id} is listed twice.` };
				if (!ids.includes(id)) {
					return {
						ok: false,
						error:
							`This ${noun} has no screenshot ${id}. Call read_profile_section for its ` +
							`screenshots' image ids.`
					};
				}
				listed.add(id);
			}
			const missing = ids.filter((id) => !listed.has(id));
			if (missing.length > 0) {
				return { ok: false, error: `List every screenshot. Missing: ${missing.join(', ')}.` };
			}
			return { ok: true };
		},

		beforeImage: async (_t, current) => orderImage(picturesOf(current)),
		// The order alone: a renamed picture leaves it right.
		guardedKeys: ['order'],

		describeChanges: (fields, previous): ProposedChange[] => {
			const names = (previous.names ?? {}) as Record<string, string>;
			const before = Array.isArray(previous.order) ? (previous.order as string[]) : [];
			const after = Array.isArray(fields[SCREENSHOT_ORDER])
				? (fields[SCREENSHOT_ORDER] as string[])
				: [];
			return [
				{
					field: SCREENSHOT_ORDER,
					label: 'Order',
					from: namedList(before, names),
					to: namedList(after, names),
					pictures: { from: shownOrder(before, previous), to: shownOrder(after, previous) },
					order: [
						{
							name: null,
							entries: after.map((id) => ({
								id: before.indexOf(id) + 1,
								name: names[id] ?? 'Screenshot',
								was: before.indexOf(id) + 1
							}))
						}
					]
				}
			];
		},

		apply: async (t, fields) => {
			await reorderGallery(section, t.id, fields[SCREENSHOT_ORDER] as string[]);
		},

		revert: async (t, previous) => {
			const order = orderNow(previous, await galleryPictures(section, t.id));
			if (order.length === 0) {
				throw new Error(`None of those screenshots is on this ${noun} any more.`);
			}
			await reorderGallery(section, t.id, order);
		}
	};

	const slot = resolveEntitySlot(section, 'logo');
	if (!slot) throw new Error(`${section} has no logo slot`);

	const logo: CapabilityDef = {
		...base,
		title: `Set this ${noun}'s logo`,
		fields: { [LOGO_MEDIA]: 'int' },
		tierFor: (_fields, current) =>
			current[LOGO]
				? {
						tier: 2,
						reason: `This would replace or remove the logo this ${noun} has.`
					}
				: { tier: 1, reason: `This ${noun} has no logo yet, so nothing is replaced.` },

		contract: `Set this ${noun}'s logo, or clear it. Most projects have none, and its
screenshots carry it; set one only when the project really has a logo.

"${LOGO_MEDIA}" is the picture's id from list_media, or the one
request_image_upload's upload returned; null clears it. The picture stays in
their media library either way. Setting one where there is none applies at
once; replacing or clearing one waits for their approval.`,

		validate: (fields, current) => {
			if (!(LOGO_MEDIA in fields)) {
				return { ok: false, error: `${LOGO_MEDIA} is required: a picture id, or null to clear.` };
			}
			const mediaId = fields[LOGO_MEDIA];
			if (mediaId === null) {
				return current[LOGO]
					? { ok: true }
					: { ok: false, error: `This ${noun} has no logo, so there is nothing to clear.` };
			}
			if (!libraryOf(current).some((entry) => entry.id === mediaId)) {
				return { ok: false, error: notInLibrary(mediaId) };
			}
			return { ok: true };
		},

		beforeImage: async (_t, current, _actor, fields) => {
			const now = current[LOGO] as ProjectPicture | null;
			const mediaId = fields[LOGO_MEDIA];
			return {
				logo: now ? recorded(now) : null,
				setting:
					typeof mediaId === 'number' ? { media_id: mediaId, name: nameIn(current, mediaId) } : null
			};
		},
		// What it would replace: a logo changed since the request was asked for
		// is not the one its card showed.
		guardedKeys: ['logo'],

		describeChanges: (_fields, previous): ProposedChange[] => {
			const now = previous.logo as RecordedPicture | null;
			const setting = previous.setting as { name?: string; media_id?: number } | null;
			const before = now ? shown(now.name, now.media_id, now.image_id) : null;
			const after = setting ? shown(setting.name ?? 'Logo', setting.media_id, null) : null;
			return [
				{
					field: LOGO_MEDIA,
					label: 'Logo',
					from: now?.name ?? '—',
					to: setting?.name ?? '—',
					pictures: {
						from: before ? [{ ...before, changed: true }] : [],
						to: after ? [{ ...after, changed: true }] : []
					}
				}
			];
		},

		apply: async (t, fields) => {
			const mediaId = fields[LOGO_MEDIA];
			if (typeof mediaId === 'number') await assignEntitySlot(slot, t.id, mediaId);
			else await clearEntitySlot(slot, t.id);
		},

		/** Draw the logo it had again, or clear the one it set. */
		revert: async (t, previous) => {
			const before = previous.logo as RecordedPicture | null;
			if (before) await assignEntitySlot(slot, t.id, before.media_id, before.crop);
			else await clearEntitySlot(slot, t.id);
		}
	};

	return {
		[`add_${section}_screenshot`]: add,
		[`remove_${section}_screenshot`]: remove,
		[`reorder_${section}_screenshots`]: reorder,
		[`set_${section}_logo`]: logo
	} as Record<ProjectImageCapability, CapabilityDef>;
}

export const PROJECT_IMAGE_CAPABILITIES = Object.assign(
	{},
	...PROJECT_IMAGE_SECTIONS.map(projectImageCapabilities)
) as Record<ProjectImageCapability, CapabilityDef>;
