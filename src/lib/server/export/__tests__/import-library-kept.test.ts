/**
 * An overwrite with a media library replaces the profile's own, but not the
 * pictures that something it keeps still shows: a post's cover, an
 * application's screenshot. Deleting those took them off for good.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { QueryBuilder, PgDialect } from 'drizzle-orm/pg-core';
import { getTableName, type SQL, type Table } from 'drizzle-orm';

const mocks = vi.hoisted(() => ({
	shown: [] as { item_id: number }[],
	asked: [] as unknown[],
	deletes: [] as { table: unknown; where: unknown }[],
	reap: vi.fn()
}));

vi.mock('#lib/server/db/index.ts', () => ({
	inDirectTransaction: (work: () => unknown) => work(),
	queryRawDirect: async (query: unknown) => {
		mocks.asked.push(query);
		return mocks.shown;
	},
	dbDirect: {
		query: {
			media_items: {
				findMany: async () => [{ id: 8, file_id: 'original', renditions: [{ file_id: 'cut' }] }]
			}
		},
		select: (fields: never) => new QueryBuilder().select(fields),
		delete: (table: unknown) => ({
			where: async (where: unknown) => void mocks.deletes.push({ table, where })
		})
	}
}));
vi.mock('#lib/server/files.ts', () => ({ uploadFile: vi.fn(), deleteFile: vi.fn() }));
vi.mock('#lib/server/uploads/reap.ts', () => ({ reapFileRefs: mocks.reap }));

import { deleteProfileMediaLibrary } from '../import-media-library';

const text = (query: unknown) => new PgDialect().sqlToQuery(query as SQL);
const deletedFrom = (name: string) =>
	text(mocks.deletes.find((d) => getTableName(d.table as Table) === name)?.where);

beforeEach(() => {
	mocks.shown = [];
	mocks.asked = [];
	mocks.deletes = [];
	mocks.reap.mockReset();
});

describe('deleteProfileMediaLibrary', () => {
	it('keeps the pictures that a kept application, post or template shows', async () => {
		mocks.shown = [{ item_id: 7 }];
		await deleteProfileMediaLibrary(12);

		const { sql } = text(mocks.asked[0]);
		for (const holder of [
			'application_media',
			'post_images',
			'posts',
			'presentation_template_assets'
		]) {
			expect(sql).toContain(`FROM ${holder} `);
		}
		expect(deletedFrom('media_items')).toMatchObject({
			sql: expect.stringContaining('not in'),
			params: [12, 7]
		});
		expect(mocks.reap).toHaveBeenCalledWith({ fileIds: ['original', 'cut'], mediaPaths: [] });
	});

	it('clears all of it when nothing kept shows any', async () => {
		await deleteProfileMediaLibrary(12);
		expect(deletedFrom('media_items').params).toEqual([12]);
	});

	it('leaves a preset that a kept picture was cut for, which could not go', async () => {
		await deleteProfileMediaLibrary(12);
		expect(deletedFrom('media_presets').sql).toContain('not exists');
	});
});
