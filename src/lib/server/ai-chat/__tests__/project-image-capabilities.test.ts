/**
 * Tests for a project's picture verbs: add, remove and reorder its
 * screenshots, and set its logo.
 *
 * What is worth pinning: which of them wait for the applicant, that each
 * refuses a picture or a screenshot the project or the library does not have,
 * that the approval card can name the pictures from what the request stored,
 * and that every undo puts back what was there, drawn again from the library
 * where the picture itself was let go.
 */

import { beforeEach, describe, expect, it, vi } from 'vitest';

interface Picture {
	renditionId: string;
	itemId: number;
	name: string;
	crop: { x: number; y: number; w: number; h: number };
	width: number;
	height: number;
}

const CROP = { x: 0, y: 0, w: 1600, h: 900 };
const picture = (renditionId: string, itemId: number, name: string): Picture => ({
	renditionId,
	itemId,
	name,
	crop: CROP,
	width: 1600,
	height: 900
});

const state = {
	gallery: [] as Picture[],
	logo: null as Picture | null,
	library: [] as { id: number; label: string }[],
	calls: [] as unknown[][],
	nextRendition: 'r-new'
};

vi.mock('#lib/server/media/gallery.ts', () => ({
	galleryPictures: () => Promise.resolve(state.gallery),
	projectLogo: () => Promise.resolve(state.logo),
	addItemToGallery: (...args: unknown[]) => {
		state.calls.push(['add', ...args]);
		const added = picture(state.nextRendition, args[2] as number, 'added');
		state.gallery = [...state.gallery, added];
		return Promise.resolve(state.gallery);
	},
	removeFromGallery: (...args: unknown[]) => {
		state.calls.push(['remove', ...args]);
		state.gallery = state.gallery.filter((p) => p.renditionId !== args[2]);
		return Promise.resolve(state.gallery);
	},
	reorderGallery: (...args: unknown[]) => {
		state.calls.push(['reorder', ...args]);
		return Promise.resolve(state.gallery);
	}
}));

vi.mock('#lib/server/media/items.ts', () => ({
	listMediaItems: () => Promise.resolve(state.library)
}));

vi.mock('#lib/server/media/slots.ts', () => ({
	resolveEntitySlot: (entityType: string, slot: string) => ({ entityType, slot }),
	assignEntitySlot: (...args: unknown[]) => {
		state.calls.push(['assign', ...args]);
		return Promise.resolve({ renditionId: 'r-logo', url: '/assets/r-logo' });
	},
	clearEntitySlot: (...args: unknown[]) => {
		state.calls.push(['clear', ...args]);
		return Promise.resolve();
	}
}));

const { PROJECT_IMAGE_CAPABILITIES, projectImageAlwaysAsks } =
	await import('../project-image-capabilities');
const { tierForWrite } = await import('#lib/server/mcp/tiers.ts');

const ACTOR = { profileId: 12, isStaff: false };
const PROJECT = { id: 64, label: 'Home NAS dashboard' };
const add = PROJECT_IMAGE_CAPABILITIES.add_side_project_screenshot;
const remove = PROJECT_IMAGE_CAPABILITIES.remove_side_project_screenshot;
const reorder = PROJECT_IMAGE_CAPABILITIES.reorder_side_project_screenshots;
const logo = PROJECT_IMAGE_CAPABILITIES.set_side_project_logo;

beforeEach(() => {
	state.gallery = [picture('r-a', 1, 'Dashboard'), picture('r-b', 2, 'Settings')];
	state.logo = null;
	state.library = [
		{ id: 1, label: 'Dashboard' },
		{ id: 2, label: 'Settings' },
		{ id: 3, label: 'Login screen' }
	];
	state.calls = [];
	state.nextRendition = 'r-new';
});

/** Validate as a call would, and the before-image a request would store. */
async function prepare(def: typeof add, fields: Record<string, unknown>) {
	const current = await def.current(PROJECT, ACTOR);
	const valid = def.validate(fields, current);
	const previous = valid.ok ? await def.beforeImage!(PROJECT, current, ACTOR, fields) : null;
	return { current, valid, previous };
}

describe('which verbs wait for the applicant', () => {
	it('always asks for a removal and a reorder, never by the title alone for the others', () => {
		expect(projectImageAlwaysAsks('remove_side_project_screenshot')).toBe(true);
		expect(projectImageAlwaysAsks('reorder_work_experience_project_screenshots')).toBe(true);
		expect(projectImageAlwaysAsks('add_side_project_screenshot')).toBe(false);
		expect(projectImageAlwaysAsks('set_side_project_logo')).toBe(false);
	});

	it('adds a screenshot directly, and removes or reorders only on approval', async () => {
		const current = await add.current(PROJECT, ACTOR);
		const tier = (capability: string, fields: Record<string, unknown>) =>
			tierForWrite({
				capability: capability as 'add_side_project_screenshot',
				current,
				fields,
				recentDirectWrites: 0
			}).tier;

		expect(tier('add_side_project_screenshot', { 'side_project.screenshot_media_id': 3 })).toBe(1);
		expect(
			tier('remove_side_project_screenshot', { 'side_project.screenshot_image_id': 'r-a' })
		).toBe(2);
		expect(
			tier('reorder_side_project_screenshots', {
				'side_project.screenshot_order': ['r-b', 'r-a']
			})
		).toBe(2);
	});

	it('sets a first logo directly, and asks before replacing or clearing one', async () => {
		const fields = { 'side_project.logo_media_id': 3 };
		const decide = async () =>
			tierForWrite({
				capability: 'set_side_project_logo',
				current: await logo.current(PROJECT, ACTOR),
				fields,
				recentDirectWrites: 0
			}).tier;

		expect(await decide()).toBe(1);
		state.logo = picture('r-logo', 2, 'Settings');
		expect(await decide()).toBe(2);
	});
});

describe('add_<project>_screenshot', () => {
	it('refuses a picture that is not in the library, or already on the project', async () => {
		expect((await prepare(add, { 'side_project.screenshot_media_id': 99 })).valid).toMatchObject({
			ok: false,
			error: expect.stringContaining('list_media')
		});
		expect((await prepare(add, { 'side_project.screenshot_media_id': 1 })).valid).toMatchObject({
			ok: false,
			error: expect.stringContaining('already')
		});
	});

	it('shows the new list on the card, and its undo takes off only what it added', async () => {
		const { valid, previous } = await prepare(add, { 'side_project.screenshot_media_id': 3 });
		expect(valid.ok).toBe(true);

		const [change] = add.describeChanges!({}, previous!);
		expect(change.from).toBe('Dashboard (cover), Settings');
		expect(change.to).toBe('Dashboard (cover), Settings, Login screen');

		await add.apply(PROJECT, { 'side_project.screenshot_media_id': 3 }, {}, ACTOR);
		await add.revert!(PROJECT, previous!, ACTOR);
		expect(state.calls).toEqual([
			['add', 'side_project', 64, 3],
			['remove', 'side_project', 64, 'r-new']
		]);
	});
});

describe('remove_<project>_screenshot', () => {
	it('refuses a screenshot the project does not have', async () => {
		const { valid } = await prepare(remove, { 'side_project.screenshot_image_id': 'r-zzz' });
		expect(valid).toMatchObject({
			ok: false,
			error: expect.stringContaining('read_profile_section')
		});
	});

	it('names the new cover on the card when the cover goes', async () => {
		const { previous } = await prepare(remove, { 'side_project.screenshot_image_id': 'r-a' });
		const [change] = remove.describeChanges!({}, previous!);
		expect(change.from).toBe('Dashboard (cover), Settings');
		expect(change.to).toBe('Settings (cover)');
	});

	it('undoes by drawing it again with its crop, back in its old place', async () => {
		const { previous } = await prepare(remove, { 'side_project.screenshot_image_id': 'r-a' });
		await remove.apply(PROJECT, { 'side_project.screenshot_image_id': 'r-a' }, {}, ACTOR);
		state.calls = [];
		state.nextRendition = 'r-a2';

		await remove.revert!(PROJECT, previous!, ACTOR);
		expect(state.calls).toEqual([
			['add', 'side_project', 64, 1, CROP],
			['reorder', 'side_project', 64, ['r-a2', 'r-b']]
		]);
	});
});

describe('reorder_<project>_screenshots', () => {
	it('takes every screenshot once', async () => {
		const field = 'side_project.screenshot_order';
		expect((await prepare(reorder, { [field]: ['r-b'] })).valid).toMatchObject({
			ok: false,
			error: expect.stringContaining('Missing: r-a')
		});
		expect((await prepare(reorder, { [field]: ['r-b', 'r-b'] })).valid).toMatchObject({
			ok: false,
			error: expect.stringContaining('twice')
		});
		expect((await prepare(reorder, { [field]: ['r-b', 'r-a'] })).valid.ok).toBe(true);
	});

	it('shows the new cover on the card, and its undo writes the old order', async () => {
		const fields = { 'side_project.screenshot_order': ['r-b', 'r-a'] };
		const { previous } = await prepare(reorder, fields);
		const [change] = reorder.describeChanges!(fields, previous!);
		expect(change.to).toBe('Settings (cover), Dashboard');

		await reorder.revert!(PROJECT, previous!, ACTOR);
		expect(state.calls).toEqual([['reorder', 'side_project', 64, ['r-a', 'r-b']]]);
	});

	it('finds a screenshot an undo drew again under a new id', async () => {
		// Undoing a later removal puts the picture back as a new rendition, and
		// the reorder's undo still has to put it where it was.
		const fields = { 'side_project.screenshot_order': ['r-b', 'r-a'] };
		const { previous } = await prepare(reorder, fields);
		state.gallery = [picture('r-b', 2, 'Settings'), picture('r-a2', 1, 'Dashboard')];

		await reorder.revert!(PROJECT, previous!, ACTOR);
		expect(state.calls).toEqual([['reorder', 'side_project', 64, ['r-a2', 'r-b']]]);
	});
});

describe('set_<project>_logo', () => {
	it('refuses clearing a logo that is not there, and a picture not in the library', async () => {
		expect((await prepare(logo, { 'side_project.logo_media_id': null })).valid.ok).toBe(false);
		expect((await prepare(logo, { 'side_project.logo_media_id': 99 })).valid.ok).toBe(false);
	});

	it('puts the old logo back on undo, or clears the one it set', async () => {
		state.logo = picture('r-logo', 2, 'Settings');
		const replacing = await prepare(logo, { 'side_project.logo_media_id': 3 });
		const [change] = logo.describeChanges!({}, replacing.previous!);
		expect([change.from, change.to]).toEqual(['Settings', 'Login screen']);

		await logo.revert!(PROJECT, replacing.previous!, ACTOR);
		expect(state.calls.at(-1)).toEqual(['assign', expect.anything(), 64, 2, CROP]);

		state.logo = null;
		const first = await prepare(logo, { 'side_project.logo_media_id': 3 });
		await logo.revert!(PROJECT, first.previous!, ACTOR);
		expect(state.calls.at(-1)).toEqual(['clear', expect.anything(), 64]);
	});
});

describe('the pictures a card shows', () => {
	const shown = (list: { name: string; thumb: string; cover?: boolean; changed?: boolean }[]) =>
		list.map(({ name, thumb, cover, changed }) => ({ name, thumb, cover, changed }));

	it('marks the screenshot an add puts on, drawn from its library item', async () => {
		const { previous } = await prepare(add, { 'side_project.screenshot_media_id': 3 });
		const [change] = add.describeChanges!({}, previous!);
		expect(shown(change.pictures!.from).map((p) => p.thumb)).toEqual([
			'/api/media/items/1/preview?w=360',
			'/api/media/items/2/preview?w=360'
		]);
		expect(shown(change.pictures!.to).at(-1)).toEqual({
			name: 'Login screen',
			thumb: '/api/media/items/3/preview?w=360',
			cover: false,
			changed: true
		});
	});

	it('marks what a removal takes off, and the cover that follows', async () => {
		const { previous } = await prepare(remove, { 'side_project.screenshot_image_id': 'r-a' });
		const [change] = remove.describeChanges!({}, previous!);
		expect(shown(change.pictures!.from)).toEqual([
			{
				name: 'Dashboard',
				thumb: '/api/media/items/1/preview?w=360',
				cover: true,
				changed: true
			},
			{ name: 'Settings', thumb: '/api/media/items/2/preview?w=360', cover: false, changed: false }
		]);
		expect(shown(change.pictures!.to)).toEqual([
			{ name: 'Settings', thumb: '/api/media/items/2/preview?w=360', cover: true, changed: false }
		]);
	});

	it("draws an older add's screenshots from their renditions, which is all it recorded", () => {
		const [change] = add.describeChanges!(
			{},
			{ order: ['r-a'], names: { 'r-a': 'Dashboard' }, adding: { media_id: 3, name: 'Login' } }
		);
		expect(change.pictures!.from.map((p) => p.thumb)).toEqual(['/assets/r-a']);
	});

	it("shows a logo's old and new picture", async () => {
		state.logo = picture('r-logo', 2, 'Settings');
		const { previous } = await prepare(logo, { 'side_project.logo_media_id': 3 });
		const [change] = logo.describeChanges!({}, previous!);
		expect(change.pictures!.from.map((p) => p.name)).toEqual(['Settings']);
		expect(change.pictures!.to.map((p) => p.full)).toEqual(['/api/media/items/3/preview?w=2000']);
	});
});
