/**
 * The two sidecars that hang off entity ids: the translation overlay and CV
 * templates.
 *
 * Translations are positional like documents, so the property that matters is
 * the same one: a target recorded on export must resolve to the right entity
 * after an import assigns entirely different ids. Templates are the other
 * shape — their config references files by id, and those ids change on import.
 */

import { describe, expect, it, vi } from 'vitest';

vi.mock('#lib/server/db/index.ts', () => ({
	dbDirect: { query: {}, insert: vi.fn(), delete: vi.fn() }
}));

vi.mock('#lib/server/files.ts', () => ({
	getFile: vi.fn(),
	uploadFile: vi.fn()
}));

import { emptyTranslationIndexMaps, resolveTranslationTarget } from '../export-translations';
import { exportFieldVariants } from '../export-profile';
import { emptyCreatedTranslationIds, resolveTranslationEntity } from '../import-translations';
import { collectFileIdCandidates } from '../export-templates';
import { rewriteConfigFileIds, splitConfigAssets } from '../import-templates';
import { foldAssetsIntoConfig } from '#lib/server/profile/presentation-templates.ts';

describe('translation targets', () => {
	function exportMaps() {
		const maps = emptyTranslationIndexMaps(7);
		maps.workExperience.set(100, 0);
		maps.workExperienceAchievement.set(200, { work_experience_index: 0, achievement_index: 2 });
		maps.sideProject.set(300, 1);
		maps.sideProjectAchievement.set(400, { side_project_index: 1, achievement_index: 0 });
		maps.education.set(500, 3);
		maps.techSkillCategory.set(600, 2);
		maps.language.set(700, 1);
		maps.reference.set(800, 2);
		return maps;
	}

	function importIds() {
		const created = emptyCreatedTranslationIds(99);
		created.workExperienceIdByIndex = [900];
		created.workExperienceAchievementIdByIndex.set('0:2', 910);
		created.sideProjectIdByIndex = [920, 921];
		created.sideProjectAchievementIdByIndex.set('1:0', 930);
		created.educationIdByIndex = [940, 941, 942, 943];
		created.techSkillCategoryIdByIndex = [950, 951, 952];
		created.languageIdByIndex = [960, 961];
		created.referenceIdByIndex = [970, 971, 972];
		return created;
	}

	// Every entity type the overlay actually uses, round-tripped through a fresh
	// set of ids — the ids on either side deliberately share nothing.
	it.each([
		['profile', 7, 'profile', 99],
		['work_experience', 100, 'work_experience', 900],
		['work_experience_achievement', 200, 'work_experience_achievement', 910],
		['side_project', 300, 'side_project', 921],
		['side_project_achievement', 400, 'side_project_achievement', 930],
		['education', 500, 'education', 943],
		['tech_skill_category', 600, 'tech_skill_category', 952],
		['language', 700, 'language', 961],
		['reference', 800, 'reference', 972]
	])('round-trips %s', (entityType, entityId, expectedType, expectedId) => {
		const target = resolveTranslationTarget(entityType as string, entityId as number, exportMaps());
		expect(target).not.toBeNull();

		expect(resolveTranslationEntity(target!, importIds())).toEqual({
			entity_type: expectedType,
			entity_id: expectedId
		});
	});

	it('drops a translation whose entity is gone', () => {
		expect(resolveTranslationTarget('work_experience', 999, exportMaps())).toBeNull();
		expect(resolveTranslationTarget('nonsense_type', 100, exportMaps())).toBeNull();
	});

	it('does not claim a profile translation from another profile', () => {
		expect(resolveTranslationTarget('profile', 8, exportMaps())).toBeNull();
	});

	it('skips a target that no longer resolves on import', () => {
		const created = emptyCreatedTranslationIds(99);
		expect(resolveTranslationEntity({ kind: 'education', education_index: 4 }, created)).toBeNull();
	});
});

describe('template assets', () => {
	const BADGE = '8306a313-6958-4bba-b325-3a4fcd9ceffd';
	const THUMB = '696aa4ad-010a-4e85-8cf2-87d77a1ea5f1';

	it('finds file ids wherever the config puts them', () => {
		const config = {
			accent: '#FFD400',
			assets: { badge: BADGE },
			thumbnail: THUMB,
			nested: [{ deeper: { alsoAnAsset: BADGE } }]
		};

		const found = collectFileIdCandidates(config);
		expect(found).toHaveLength(2);
		expect(found).toEqual(expect.arrayContaining([BADGE, THUMB]));
	});

	it('ignores values that merely look like config', () => {
		expect(collectFileIdCandidates({ accent: '#FFD400', font: 'Poppins' })).toEqual([]);
	});

	it('rewrites every reference to a reuploaded asset', () => {
		const config = { assets: { badge: BADGE }, thumbnail: THUMB, copy: [BADGE] };
		const idMap = new Map([
			[BADGE, 'new-badge-id'],
			[THUMB, 'new-thumb-id']
		]);

		expect(rewriteConfigFileIds(config, idMap)).toEqual({
			assets: { badge: 'new-badge-id' },
			thumbnail: 'new-thumb-id',
			copy: ['new-badge-id']
		});
	});

	it('leaves the config untouched when nothing was reuploaded', () => {
		const config = { assets: { badge: BADGE }, fonts: { body: 'Carlito' } };
		expect(rewriteConfigFileIds(config, new Map())).toEqual(config);
	});
});

/**
 * The archive keeps the ids in the config; the database keeps them in rows.
 *
 * That split is the compatibility story: an export written before
 * `presentation_template_assets` existed is the same file as one written after, so
 * the import has to turn config into rows, and the export has to turn rows
 * back into config. These two functions are the seam, and the property worth
 * asserting is that they compose back to where they started.
 */
describe('template assets across the archive boundary', () => {
	const BADGE = '8306a313-6958-4bba-b325-3a4fcd9ceffd';
	const THUMB = '696aa4ad-010a-4e85-8cf2-87d77a1ea5f1';

	it('lifts both shapes of asset reference out of a config', () => {
		const { config, assets } = splitConfigAssets({
			accent: '#FFD400',
			assets: { badge: BADGE },
			thumbnail: THUMB
		});

		expect(assets).toEqual(
			expect.arrayContaining([
				{ key: 'badge', fileId: BADGE },
				{ key: 'thumbnail', fileId: THUMB }
			])
		);
		// What is left is the config without any file references in it.
		expect(config).toEqual({ accent: '#FFD400' });
	});

	it('round-trips: split then fold is the config it started as', () => {
		const original = { accent: '#FFD400', assets: { badge: BADGE }, thumbnail: THUMB };
		const { config, assets } = splitConfigAssets(original);

		expect(
			foldAssetsIntoConfig(
				config as object,
				assets.map((a) => ({ key: a.key, file_id: a.fileId, rendition_id: null }))
			)
		).toEqual(original);
	});

	// The export's rule is deliberately wider than the import's: it collects any
	// uuid-shaped string so an asset under a key nobody anticipated still
	// travels. A value the import does not recognise as a slot has to stay in
	// the config rather than vanish, or the next export would not find it.
	it('leaves an unrecognised reference in the config', () => {
		const { config, assets } = splitConfigAssets({
			assets: { badge: BADGE, notAUuid: 'poppins' },
			somethingElse: THUMB
		});

		expect(assets).toEqual([{ key: 'badge', fileId: BADGE }]);
		expect(config).toEqual({ assets: { notAUuid: 'poppins' }, somethingElse: THUMB });
		// And the wider export rule still sees it, so it is still exportable.
		expect(collectFileIdCandidates(config)).toEqual([THUMB]);
	});

	it('passes a config with no assets through unchanged', () => {
		const config = { accent: '#FFD400', fonts: { body: 'Carlito' } };
		expect(splitConfigAssets(config)).toEqual({ config, assets: [] });
	});
});

describe('alternative wordings in the payload', () => {
	const variant = (id: number, entity_type: string, entity_id: number) => ({
		id,
		entity_type,
		entity_id,
		field: entity_type === 'profile' ? 'title' : 'position',
		label: `wording ${id}`,
		value: `value ${id}`,
		note: null,
		sort: id
	});
	// Profile 7; role 100 is first in the payload and role 101 second; role
	// 100's third achievement is 200.
	function positions() {
		const maps = emptyTranslationIndexMaps(7);
		maps.workExperience.set(100, 0);
		maps.workExperience.set(101, 1);
		maps.workExperienceAchievement.set(200, { work_experience_index: 0, achievement_index: 2 });
		return maps;
	}

	it('names each wording’s row by position, the way a translation does', () => {
		const exported = exportFieldVariants(
			[
				variant(1, 'profile', 7),
				variant(2, 'work_experience', 101),
				variant(3, 'work_experience_achievement', 200)
			],
			positions()
		);
		expect(exported.map((e) => e.exported.target)).toEqual([
			{ kind: 'profile' },
			{ kind: 'work_experience', work_experience_index: 1 },
			{ kind: 'work_experience_achievement', work_experience_index: 0, achievement_index: 2 }
		]);
		// No database id travels: the row is found again by where it sits.
		expect(exported[1].exported).not.toHaveProperty('id');
		expect(exported[1].exported).not.toHaveProperty('entity_id');
	});

	// Read back without its row it would have nowhere to land. And it has to
	// go BEFORE positions are handed out: the translation overlay is numbered
	// by this order, so a gap would shift every later wording's translation
	// onto its neighbour.
	it('leaves out a wording whose row is not in the payload, without leaving a gap', () => {
		const exported = exportFieldVariants(
			[
				variant(1, 'profile', 7),
				variant(2, 'work_experience', 999),
				variant(3, 'profile', 8),
				variant(4, 'work_experience', 100)
			],
			positions()
		);
		expect(exported.map((e) => e.id)).toEqual([1, 4]);
		expect(exported.map((e) => e.exported.value)).toEqual(['value 1', 'value 4']);
	});

	it('carries the templates a wording is the default in, by slug', () => {
		const exported = exportFieldVariants(
			[variant(1, 'profile', 7), variant(2, 'profile', 7)],
			positions(),
			new Map([[2, ['one-page']]])
		);
		expect(exported[0].exported).not.toHaveProperty('default_in');
		expect(exported[1].exported.default_in).toEqual(['one-page']);
	});

	it('reads an older archive’s role position back as the same row', () => {
		// Archives written before any row but a role could have wordings say
		// `work_experience_index`, and nothing for the profile's own fields.
		const created = emptyCreatedTranslationIds(7);
		created.workExperienceIdByIndex[1] = 55;
		expect(
			resolveTranslationEntity({ kind: 'work_experience', work_experience_index: 1 }, created)
		).toEqual({ entity_type: 'work_experience', entity_id: 55 });
	});
});
