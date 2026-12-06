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
import type { EntityPosition, TranslationTarget } from './types';

export type { EntityPosition };

export type EntityMap = (entityType: string, entityId: number) => number | null;

/** A stored (entity_type, entity_id) pair as a position, or null when the payload has no such row. */
export function entityPosition(
	entityType: string,
	entityId: number,
	from: TranslationIndexMaps
): EntityPosition | null {
	switch (entityType) {
		case 'tech_skill': {
			const at = from.techSkill.get(entityId);
			return at ? { kind: 'tech_skill', ...at } : null;
		}
		case 'work_experience_technology': {
			const at = from.workExperienceTechnology.get(entityId);
			return at ? { kind: 'work_experience_technology', ...at } : null;
		}
		case 'work_experience_project': {
			const at = from.workExperienceProject.get(entityId);
			return at ? { kind: 'work_experience_project', ...at } : null;
		}
		default:
			return resolveTranslationTarget(entityType, entityId, from);
	}
}

/**
 * The row an import made at a position, as the pair a decision stores. Null
 * for a position the import did not write, and for anything that is not a
 * position: this reads a payload, which is a file someone uploaded.
 */
export function entityAtPosition(
	position: unknown,
	to: CreatedTranslationIds
): { entity_type: string; entity_id: number } | null {
	if (!position || typeof position !== 'object') return null;
	const at = position as Record<string, unknown>;
	// Every index is a place in a list. Anything else ("length", say, which a
	// list answers with a number) would name a row nobody chose.
	for (const [key, value] of Object.entries(at)) {
		if (key.endsWith('_index') && !(Number.isInteger(value) && (value as number) >= 0)) return null;
	}
	const found = (entity_type: string, id: number | undefined) =>
		typeof id === 'number' ? { entity_type, entity_id: id } : null;
	switch (at.kind) {
		case 'tech_skill':
			return found(
				'tech_skill',
				to.techSkillIdByIndex.get(`${String(at.category_index)}:${String(at.skill_index)}`)
			);
		case 'work_experience_technology':
			return found(
				'work_experience_technology',
				to.workExperienceTechnologyIdByIndex.get(
					`${String(at.work_experience_index)}:${String(at.technology_index)}`
				)
			);
		case 'work_experience_project':
			return found(
				'work_experience_project',
				to.workExperienceProjectIdByIndex.get(
					`${String(at.work_experience_index)}:${String(at.project_index)}`
				)
			);
		default: {
			const row = resolveTranslationEntity(position as TranslationTarget, to);
			return row && typeof row.entity_id === 'number' ? row : null;
		}
	}
}

export function entityMap(from: TranslationIndexMaps, to: CreatedTranslationIds): EntityMap {
	return (entityType, entityId) => {
		const position = entityPosition(entityType, entityId, from);
		return position ? (entityAtPosition(position, to)?.entity_id ?? null) : null;
	};
}
