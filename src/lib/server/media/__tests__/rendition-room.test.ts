/** Past the ceiling for an account's cut pictures nothing more is drawn (SEC-020). */
import { beforeEach, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
	room: 0,
	row: {} as Record<string, unknown>,
	draw: vi.fn(),
	atOnce: 0,
	most: 0
}));

vi.mock('#lib/server/uploads/usage.ts', () => ({ renditionRoomLeft: async () => mocks.room }));
vi.mock('#lib/server/db/index.ts', () => {
	const update = {
		set: () => update,
		where: () => update,
		returning: async () => [{ id: mocks.row.id }]
	};
	return {
		dbDirect: {
			query: { media_renditions: { findFirst: async () => mocks.row } },
			update: () => update
		},
		queryRawDirect: async () => []
	};
});
vi.mock('#lib/server/files.ts', () => ({
	getFile: async () => Buffer.from('original'),
	uploadFile: async () => ({ id: 'file', filename_disk: 'f.png', type: 'image/png', filesize: 9 }),
	deleteFile: async () => {}
}));
vi.mock('../render', () => ({ renderImage: mocks.draw }));

import { ensureRendered } from '../renditions';

const undrawn = {
	id: 'r1',
	format: 'png',
	width: 100,
	height: 100,
	item: { id: 5, file_id: 'original', format: 'png', width: 100, height: 100 },
	preset: null,
	file: null
};

beforeEach(() => {
	mocks.row = undrawn;
	mocks.room = 1;
	mocks.atOnce = mocks.most = 0;
	mocks.draw.mockReset().mockImplementation(async () => {
		mocks.most = Math.max(mocks.most, ++mocks.atOnce);
		await new Promise((resolve) => setTimeout(resolve, 5));
		mocks.atOnce--;
		return { bytes: Buffer.from('cut'), quality: null, fits: true };
	});
	vi.spyOn(console, 'warn').mockImplementation(() => {});
});

it('draws a cut while there is room, and none after', async () => {
	expect(await ensureRendered('r1')).toMatchObject({ fileId: 'file' });
	mocks.room = 0;
	expect(await ensureRendered('r1')).toBeNull();
	expect(mocks.draw).toHaveBeenCalledTimes(1);
});

it('draws one again whose file is gone, room or not: it was counted', async () => {
	mocks.room = 0;
	mocks.row = { ...undrawn, file: { id: 'old', filename_disk: 'not-there.png' } };
	expect(await ensureRendered('r1')).toMatchObject({ fileId: 'file' });
});

it('draws two at a time', async () => {
	await Promise.all(Array.from({ length: 6 }, () => ensureRendered('r1')));
	expect(mocks.draw).toHaveBeenCalledTimes(6);
	expect(mocks.most).toBe(2);
});
