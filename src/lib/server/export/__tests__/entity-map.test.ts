/**
 * Which row in a copy stands for which row in its source.
 *
 * A version made for one job names bullets, skills and technologies by id. A
 * copy that pointed one of those at the wrong row would print a document the
 * source never chose, with nothing to show for it, so the two cases that
 * matter are pinned here: the right row, and no row at all.
 */
import { describe, expect, it } from 'vitest';
import { entityMap } from '../entity-map';
import { emptyTranslationIndexMaps } from '../export-translations';
import { emptyCreatedTranslationIds } from '../import-translations';

function maps() {
	const from = emptyTranslationIndexMaps(1);
	const to = emptyCreatedTranslationIds(2);

	// Two roles in the source, 10 and 11, written to the copy as 500 and 501.
	from.workExperience.set(10, 0);
	from.workExperience.set(11, 1);
	to.workExperienceIdByIndex = [500, 501];

	// The second role's second bullet.
	from.workExperienceAchievement.set(77, { work_experience_index: 1, achievement_index: 1 });
	to.workExperienceAchievementIdByIndex.set('1:1', 707);

	from.workExperienceTechnology.set(31, { work_experience_index: 0, technology_index: 2 });
	to.workExperienceTechnologyIdByIndex.set('0:2', 301);

	from.workExperienceProject.set(41, { work_experience_index: 1, project_index: 0 });
	to.workExperienceProjectIdByIndex.set('1:0', 401);

	from.techSkillCategory.set(5, 0);
	to.techSkillCategoryIdByIndex = [50];
	from.techSkill.set(61, { category_index: 0, skill_index: 3 });
	to.techSkillIdByIndex.set('0:3', 601);

	from.sideProject.set(9, 0);
	to.sideProjectIdByIndex = [90];

	return entityMap(from, to);
}

describe('entityMap', () => {
	it('finds the row a translation could name, through the overlay’s own positions', () => {
		const map = maps();
		expect(map('work_experience', 11)).toBe(501);
		expect(map('work_experience_achievement', 77)).toBe(707);
		expect(map('tech_skill_category', 5)).toBe(50);
		expect(map('side_project', 9)).toBe(90);
		expect(map('profile', 1)).toBe(2);
	});

	it('finds the three kinds no translation names', () => {
		const map = maps();
		expect(map('tech_skill', 61)).toBe(601);
		expect(map('work_experience_technology', 31)).toBe(301);
		expect(map('work_experience_project', 41)).toBe(401);
	});

	it('answers null for a row the payload did not carry, and for a kind it does not know', () => {
		const map = maps();
		expect(map('work_experience_achievement', 78)).toBeNull();
		expect(map('tech_skill', 62)).toBeNull();
		expect(map('work_experience_technology', 32)).toBeNull();
		expect(map('profile', 99)).toBeNull();
		expect(map('something_else', 10)).toBeNull();
	});
});
