import { describe, expect, test, vi } from 'vitest';
import { asc } from 'drizzle-orm';
import {
	side_project_technologies,
	work_experience_project_technologies,
	work_experience_technologies
} from '#lib/server/db/schema.ts';

// Only the shape of the include is under test; the queries need a database.
vi.mock('#lib/server/db/index.ts', () => ({ dbDirect: {} }));

const { PROFILE_INCLUDE } = await import('../default');

/**
 * Every document is drawn from the tree this include builds, and a list in it
 * with no ordering comes back in whatever order the database returns the rows.
 * Nothing fails when one is missing: the line just prints shuffled, and reads
 * differently from the page it was edited on.
 */
/**
 * A public page takes what its owner hid from the version it shows. A version
 * missing from the tree reads as one that hides nothing.
 */
test('every version is loaded, whatever its status', () => {
	expect(PROFILE_INCLUDE.profile_versions).not.toHaveProperty('where');
});

describe('the order of a technology line', () => {
	const role = PROFILE_INCLUDE.work_experiences.with;

	test("is the applicant's own, on a role, a role project and a side project", () => {
		expect(role.work_experience_technologies.orderBy).toEqual(
			asc(work_experience_technologies.sort)
		);
		expect(role.work_experience_projects.with.work_experience_project_technologies.orderBy).toEqual(
			asc(work_experience_project_technologies.sort)
		);
		expect(PROFILE_INCLUDE.side_projects.with.side_project_technologies.orderBy).toEqual(
			asc(side_project_technologies.sort)
		);
	});
});
