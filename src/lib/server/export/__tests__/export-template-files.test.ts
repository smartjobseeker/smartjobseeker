/** A template's archive holds the files of its own asset rows, and no other. */
import { beforeEach, expect, it, vi } from 'vitest';

const OWN = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
/** Somebody else's file, whose id an imported config names. */
const FOREIGN = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';

const mocks = vi.hoisted(() => ({ asked: [] as string[], templates: [] as unknown[] }));
vi.mock('#lib/server/db/schema.ts', () => ({
	files: {},
	media_items: {},
	media_renditions: {},
	presentation_templates: {}
}));
vi.mock('drizzle-orm', () => ({
	and: () => null,
	asc: () => null,
	eq: () => null,
	inArray: (_column: unknown, ids: string[]) => ids
}));
vi.mock('#lib/server/db/index.ts', () => ({
	dbDirect: {
		query: {
			presentation_templates: { findMany: async () => mocks.templates },
			files: {
				findMany: async ({ where }: { where: string[] }) => {
					mocks.asked.push(...where);
					return where.map((id) => ({ id, filename_download: `${id}.png` }));
				}
			}
		}
	}
}));
vi.mock('#lib/server/files.ts', () => ({ getFile: async (id: string) => Buffer.from(id) }));
vi.mock('#lib/server/media/renditions.ts', () => ({ ensureRendered: async () => null }));

import { buildTemplateExport } from '../export-templates';

beforeEach(() => {
	mocks.asked.length = 0;
});

it('takes the files its rows name, and leaves an id in the config alone', async () => {
	mocks.templates = [
		{
			name: 'T',
			slug: 't',
			kind: 'document',
			config: { note: FOREIGN, nested: [{ deeper: FOREIGN }] },
			presentation_template_assets: [{ key: 'badge', file_id: OWN, rendition_id: null }]
		}
	];
	const { templates, assetPayloads } = await buildTemplateExport(1, true);
	expect(mocks.asked).toEqual([OWN]);
	expect(assetPayloads.map((asset) => asset.buffer.toString())).toEqual([OWN]);
	expect(templates[0].config).toMatchObject({ assets: { badge: OWN } });
});
