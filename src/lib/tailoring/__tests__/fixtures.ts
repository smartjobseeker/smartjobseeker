/**
 * A candidate and the options the selection tests start from.
 */
import { DEFAULT_SELECTION, PROMOTION_MARGIN, type Candidate } from '..';
import { OVERRIDE_ENTITIES } from '../../version-overrides';

export function bullet(
	id: number,
	roleId: number,
	score: number,
	over: Partial<Candidate> = {}
): Candidate {
	return {
		entityType: OVERRIDE_ENTITIES.achievement,
		entityId: id,
		parentId: roleId,
		label: `bullet ${id}`,
		chars: 100,
		visible: true,
		pinned: false,
		score,
		...over
	};
}

export const OPTS = {
	floor: 0.3,
	promotionMargin: PROMOTION_MARGIN.semantic,
	...DEFAULT_SELECTION
};
