/**
 * Deleting a version must not put back what the versions built on it hid
 * through it (SEC-084). Read through the filter that prints the documents, so
 * what is compared is what somebody would see.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';

const { mockVersions, mockRaw, inserted } = vi.hoisted(() => ({
	mockVersions: vi.fn(),
	mockRaw: vi.fn(),
	inserted: [] as Record<string, unknown>[]
}));

vi.mock('#lib/server/db/index.ts', () => ({
	dbDirect: {
		query: { profile_versions: { findMany: mockVersions } },
		insert: () => ({
			values: (rows: Record<string, unknown>[]) => {
				inserted.push(...rows);
				return { onConflictDoNothing: async () => undefined };
			}
		})
	},
	queryRaw: vi.fn(),
	queryRawDirect: mockRaw
}));

const wordings = vi.hoisted(() => ({ rows: [] as unknown[], variants: [] as unknown[] }));
vi.mock('../field-variants', () => ({
	wordingRowsFor: async () => wordings.rows,
	listFieldVariants: async () => wordings.variants
}));

import { PgDialect } from 'drizzle-orm/pg-core';
import type { SQL } from 'drizzle-orm';
import { createProfileFilter } from '#lib/components/ProfileDisplay/profile-filter.ts';
import {
	keepHiddenWithout,
	keptHidden,
	keptWordings,
	type VersionWithDecisions
} from '../hidden-by-base';
import { overrideKey } from '#lib/version-overrides.ts';
import { retireVersionTag } from '#lib/profile-visibility.ts';

const ROLE = 'work_experience';
const decided = (action: 'include' | 'exclude', ...ids: number[]) =>
	ids.map((entity_id) => ({ entity_type: ROLE, entity_id, action, reason: null }));

const version = (
	id: number,
	slug: string,
	on: number[] = [],
	overrides: VersionWithDecisions['overrides'] = []
) => ({
	id,
	slug,
	toggles: [],
	extension_links: on.map((extended_id) => ({ extended_id })),
	overrides
});
type Version = ReturnType<typeof version>;
type Row = { id: number; tags: string[] };

const printed = (versions: Version[], rows: Row[], slug: string) =>
	createProfileFilter(versions, 'resume', null, slug)
		.filterOnTags(rows, ROLE)
		.map((row) => row.id);

/** The profile as it is once `deleted` is gone and what it hid is kept. */
function without(deleted: Version, versions: Version[], rows: Row[]) {
	const kept = keptHidden(versions, deleted.id);
	return {
		rows: rows.map(({ id, tags }) => {
			const added = kept
				.filter(({ putOn }) => !putOn.has(overrideKey(ROLE, id)))
				.filter(({ lostSlugs }) => lostSlugs.some((slug) => tags.includes(`!${slug}`)))
				.map(({ slug }) => `!${slug}`);
			return { id, tags: retireVersionTag([...tags, ...added], deleted.slug) };
		}),
		versions: versions
			.filter((v) => v.id !== deleted.id)
			.map((v) => ({
				...v,
				extension_links: v.extension_links.filter((link) => link.extended_id !== deleted.id),
				overrides: [...v.overrides, ...(kept.find((k) => k.versionId === v.id)?.leftOut ?? [])]
			}))
	};
}

describe('what a version hid through one that is deleted', () => {
	const rows: Row[] = [
		{ id: 1, tags: [] },
		{ id: 2, tags: ['!base'] },
		{ id: 3, tags: ['!root'] },
		{ id: 4, tags: [] },
		{ id: 5, tags: [] },
		{ id: 6, tags: ['!other'] }
	];

	it.each([
		[
			'one it builds on',
			[version(1, 'base', [], decided('exclude', 4)), version(2, 'child', [1])],
			['child']
		],
		[
			'one that was itself built on another',
			[
				version(3, 'root', [], decided('exclude', 5)),
				version(1, 'base', [3], decided('exclude', 4)),
				version(2, 'child', [1]),
				version(4, 'grandchild', [2])
			],
			['child', 'grandchild']
		],
		[
			'one whose decision went before that of another it still builds on',
			[
				version(1, 'base', [], decided('exclude', 4)),
				version(5, 'second', [], decided('include', 4)),
				version(2, 'child', [1, 5])
			],
			['child']
		],
		[
			'one it overruled for some rows',
			[
				version(1, 'base', [], decided('exclude', 4, 5)),
				version(2, 'child', [1], decided('include', 2, 4))
			],
			['child']
		],
		[
			'one that put a row on which another kept off',
			[
				version(3, 'root'),
				version(1, 'base', [3], decided('include', 1, 2, 3)),
				version(2, 'child', [1])
			],
			['child']
		]
	])('stays as it was: %s', (_what, versions, watched) => {
		const base = versions.find((v) => v.slug === 'base')!;
		const after = without(base, versions, rows);
		for (const slug of watched) {
			expect(printed(after.versions, after.rows, slug)).toEqual(printed(versions, rows, slug));
		}
	});

	it('keeps a row off that it puts on itself, for when it takes that back', () => {
		const versions = [version(1, 'base'), version(2, 'child', [1], decided('include', 2))];
		const after = without(versions[0], versions, rows);
		expect(printed(after.versions, after.rows, 'child')).toContain(2);
		const takenBack = after.versions.map((v) => ({ ...v, overrides: [] }));
		expect(printed(takenBack, after.rows, 'child')).not.toContain(2);
	});

	it('changes nothing for a version that does not build on it, or still has it otherwise', () => {
		const versions = [
			version(3, 'root', [], decided('exclude', 5)),
			version(1, 'base', [3]),
			version(2, 'child', [1, 3]),
			version(6, 'apart')
		];
		expect(keptHidden(versions, 1)).toEqual([
			{ versionId: 2, slug: 'child', lostSlugs: ['base'], leftOut: [], putOn: new Set() }
		]);
	});
});

describe('the wording a version printed through one that is deleted', () => {
	const wording = (id: number, field: string) => ({
		id,
		entity: 'work_experience' as const,
		entity_id: 1,
		field,
		label: '',
		value: `wording ${id}`
	});
	const variants = [
		wording(21, 'summary'),
		wording(22, 'summary'),
		wording(23, 'description'),
		{ ...wording(24, 'summary'), version_id: 1 }
	];
	const pick = (version_id: number, entity_id: number, action = 'include') => ({
		id: version_id * 100 + entity_id,
		version_id,
		entity_id,
		action,
		source: 'user',
		reason: null
	});
	const versions = [version(3, 'root'), version(1, 'base', [3]), version(2, 'child', [1])];
	const kept = (...rows: ReturnType<typeof pick>[]) =>
		keptWordings(versions, 1, rows, variants).map((k) => [k.versionId, k.variantId]);

	it('is picked by the version that stays', () => {
		expect(kept(pick(1, 21), pick(3, 23))).toEqual([
			[2, 21],
			[2, 23]
		]);
	});

	it('is the one that counted, and not one it chose against', () => {
		expect(kept(pick(1, 21), pick(3, 22))).toEqual([[2, 21]]);
		expect(kept(pick(1, 21), pick(2, 22))).toEqual([]);
		expect(kept(pick(1, 21), pick(2, 21, 'exclude'))).toEqual([]);
	});

	it('is not a text that goes with the deleted one', () => {
		expect(kept(pick(1, 24))).toEqual([]);
	});
});

describe('keepHiddenWithout', () => {
	beforeEach(() => {
		vi.clearAllMocks();
		inserted.length = 0;
	});

	it('writes the tags and the decisions of the version that stays', async () => {
		const updates: unknown[][] = [];
		mockVersions.mockResolvedValue([
			version(
				1,
				'base',
				[],
				[...decided('exclude', 4), { entity_type: 'education', entity_id: 5, action: 'include' }]
			),
			version(2, 'child', [1])
		]);
		mockRaw.mockImplementation(async (query: SQL) => {
			const { sql, params } = new PgDialect().sqlToQuery(query);
			if (sql.startsWith('UPDATE education')) updates.push(params);
			if (!/^SELECT id, tags FROM education/.test(sql)) return [];
			expect(params).toContain(9);
			return [
				{ id: 1, tags: ['cv', '! Base'] },
				{ id: 2, tags: ['base'] },
				{ id: 3, tags: ['!base', '!child'] },
				{ id: 4, tags: ['!other'] },
				{ id: 5, tags: ['!base'] }
			];
		});

		await keepHiddenWithout(9, 1);

		const { sql, params } = new PgDialect().sqlToQuery(mockVersions.mock.calls[0][0].where);
		expect([sql, params]).toEqual([expect.stringContaining('"profile_id" = $1'), [9]]);

		expect(updates).toEqual([[JSON.stringify(['cv', '! Base', '!child']), 1]]);
		expect(inserted).toEqual([
			expect.objectContaining({
				version_id: 2,
				entity_type: ROLE,
				entity_id: 4,
				action: 'exclude',
				source: 'user'
			})
		]);
	});
});
