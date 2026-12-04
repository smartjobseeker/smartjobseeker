/**
 * Which row in a copy stands for which row in its source.
 *
 * A profile is copied by exporting it and importing the payload, so every row
 * gets a new id. The payload needs no ids: it nests, and what it cannot nest
 * (translations, documents) names its parent by position. Some things outside
 * the payload name profile rows by id all the same: a version made for one job
 * says which bullets and skills it prints, and a story says which project it is
 * about. A copy on the same database (`demo/copy-applications.ts`) carries
 * those over, and asks here where each id went.
 *
 * The answer comes from the two records the round trip already keeps: the
 * export's position of every row it read, and the import's id for every
 * position it wrote. A row the payload did not carry has no position, and the
 * answer is null: the caller drops what pointed at it, since pointing it at
 * another row would print something the source never chose.
 */
import { resolveTranslationTarget, type TranslationIndexMaps } from './export-translations';
import { resolveTranslationEntity, type CreatedTranslationIds } from './import-translations';

export type EntityMap = (entityType: string, entityId: number) => number | null;

export function entityMap(from: TranslationIndexMaps, to: CreatedTranslationIds): EntityMap {
	return (entityType, entityId) => {
		switch (entityType) {
			// The three kinds no translation names, so the overlay's own
			// resolvers do not know them.
			case 'tech_skill': {
				const at = from.techSkill.get(entityId);
				return at
					? (to.techSkillIdByIndex.get(`${at.category_index}:${at.skill_index}`) ?? null)
					: null;
			}
			case 'work_experience_technology': {
				const at = from.workExperienceTechnology.get(entityId);
				return at
					? (to.workExperienceTechnologyIdByIndex.get(
							`${at.work_experience_index}:${at.technology_index}`
						) ?? null)
					: null;
			}
			case 'work_experience_project': {
				const at = from.workExperienceProject.get(entityId);
				return at
					? (to.workExperienceProjectIdByIndex.get(
							`${at.work_experience_index}:${at.project_index}`
						) ?? null)
					: null;
			}
			default: {
				const target = resolveTranslationTarget(entityType, entityId, from);
				if (!target) return null;
				return resolveTranslationEntity(target, to)?.entity_id ?? null;
			}
		}
	};
}
