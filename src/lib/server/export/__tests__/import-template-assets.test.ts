/**
 * What a profile import may store as a template's assets.
 *
 * `/assets/[id]` serves a template's assets to anyone, so two things an
 * archive says are not taken on its word.
 *
 * **What a file is.** An asset is stored when its bytes are a picture, under
 * a name and a type this code gives it. The archive's own file name used to
 * decide the type, so `page.html` became a page served from the app's origin.
 *
 * **Whose a file is.** A config can name any uuid in an asset slot. An asset
 * row is written only for a file this import stored: a row for a file that
 * was already there made someone else's upload a public asset of the
 * importer's template, and a part of its next export.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';

const uploads: { filename: string; mimeType?: string; buffer: Buffer }[] = [];
const templateRows: unknown[] = [];
const assetRows: { key: string; file_id: string | null; rendition_id: string | null }[] = [];

vi.mock('#lib/server/db/index.ts', () => ({
	inDirectTransaction: (work: () => unknown) => work(),
	dbDirect: {
		query: {
			presentation_templates: { findMany: async () => [] },
			media_renditions: { findMany: async () => [] }
		},
		insert: () => ({
			values: (values: unknown) => ({
				returning: async () => {
					templateRows.push(values);
					return [{ id: 7 }];
				},
				onConflictDoNothing: async () => {
					assetRows.push(...(values as typeof assetRows));
				}
			})
		})
	}
}));
vi.mock('#lib/server/files.ts', () => ({
	uploadFile: async (options: { filename: string; mimeType?: string; buffer: Buffer }) => {
		uploads.push(options);
		return { id: `11111111-1111-4111-8111-00000000000${uploads.length}` };
	}
}));
vi.mock('#lib/server/uploads/public-image.ts', async (original) => ({
	...(await original<typeof import('#lib/server/uploads/public-image.ts')>()),
	stripImageMetadata: async (bytes: Buffer) => bytes
}));

import { importResumeTemplates } from '../import-templates';

const PNG = Buffer.concat([
	Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
	Buffer.alloc(16)
]);
const HTML = Buffer.from('<!doctype html><script>fetch("/api/profile")</script>');

const SOURCE_ID = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
/** A file that exists on the instance and is not in the archive. */
const SOMEONE_ELSES = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';

beforeEach(() => {
	uploads.length = 0;
	assetRows.length = 0;
	vi.spyOn(console, 'warn').mockImplementation(() => {});
});

describe('importResumeTemplates', () => {
	it('stores a picture under a name and a type taken from its bytes', async () => {
		await importResumeTemplates(
			1,
			[
				{
					name: 'T',
					slug: 't',
					config: { assets: { badge: SOURCE_ID } },
					assets: [{ file_id: SOURCE_ID, filename: 'badge.html', archivePath: 'a/badge' }]
				}
			] as never,
			new Map([['a/badge', PNG]])
		);

		expect(uploads).toHaveLength(1);
		expect(uploads[0].filename).toBe('badge.png');
		expect(uploads[0].mimeType).toBe('image/png');
		expect(assetRows).toEqual([expect.objectContaining({ key: 'badge', rendition_id: null })]);
		expect(assetRows[0].file_id).toMatch(/^11111111-/);
	});

	it('does not store an asset that is not a picture, whatever it is called', async () => {
		const result = await importResumeTemplates(
			1,
			[
				{
					name: 'T',
					slug: 't',
					config: { assets: { badge: SOURCE_ID } },
					assets: [{ file_id: SOURCE_ID, filename: 'badge.png', archivePath: 'a/badge' }]
				}
			] as never,
			new Map([['a/badge', HTML]])
		);

		expect(uploads).toHaveLength(0);
		expect(assetRows).toHaveLength(0);
		// The template itself still comes in, without the picture.
		expect(result.imported).toBe(1);
		expect(result.assetsRestored).toBe(0);
	});

	// Each would put 36 characters where one was, a million times over (SEC-008).
	it('takes no short text for the id of an asset', async () => {
		const config = { colour: 'a7a7a7' };
		await importResumeTemplates(
			1,
			[
				{
					name: 'T',
					slug: 't',
					config,
					assets: [{ file_id: '7', filename: 'b.png', archivePath: 'a/badge' }]
				}
			] as never,
			new Map([['a/badge', PNG]])
		);
		expect(uploads).toHaveLength(0);
		expect(templateRows.at(-1)).toMatchObject({ config: expect.objectContaining(config) });
	});

	it('leaves out a template whose config is a flood of text', async () => {
		const template = (length: number) => ({
			name: 'T',
			slug: 't',
			config: { x: '7'.repeat(length) }
		});
		const result = await importResumeTemplates(
			1,
			[template(600_000), template(1000)] as never,
			new Map()
		);
		expect(result.imported).toBe(1);
	});

	// Its bytes were not counted: the library's rendition is what brings it back.
	it('stores no copy of a rendition the library lists but could not restore', async () => {
		const bring = (listed: string[]) =>
			importResumeTemplates(
				1,
				[
					{
						name: 'T',
						slug: 't',
						config: { assets: { badge: SOURCE_ID } },
						assets: [
							{ file_id: SOURCE_ID, filename: 'b.png', archivePath: 'a/badge', rendition: true }
						]
					}
				] as never,
				new Map([['a/badge', PNG]]),
				new Map(),
				new Set(listed)
			);
		await bring([SOURCE_ID]);
		expect(uploads).toHaveLength(0);
		// An archive without a library has only this copy.
		await bring([]);
		expect(uploads).toHaveLength(1);
	});

	it('writes no asset row for a file the archive did not bring', async () => {
		await importResumeTemplates(
			1,
			[
				{
					name: 'T',
					slug: 't',
					config: { assets: { badge: SOMEONE_ELSES }, thumbnail: SOMEONE_ELSES },
					assets: []
				}
			] as never,
			new Map()
		);

		expect(uploads).toHaveLength(0);
		expect(assetRows).toHaveLength(0);
	});
});
