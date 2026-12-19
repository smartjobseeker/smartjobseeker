import type { PageServerLoad } from './$types';
import { asc, eq } from 'drizzle-orm';
import { dbDirect as db } from '#lib/server/db/index.ts';
import {
	work_experience_project_technologies,
	work_experience_projects
} from '#lib/server/db/schema.ts';

export const load: PageServerLoad = async ({ parent }) => {
	// `parent()` for the role, not `params`: the layout's ownership check has to
	// be awaited to be a check.
	const { role } = await parent();

	const projects = await db.query.work_experience_projects.findMany({
		where: eq(work_experience_projects.work_experience_id, role.id),
		orderBy: asc(work_experience_projects.sort),
		with: {
			work_experience_project_technologies: {
				orderBy: asc(work_experience_project_technologies.sort)
			},
			// Ids only: the list shows how many sources a project has, and the
			// project's own page loads them when it needs to render them.
			profile_document_projects: { columns: { id: true } }
		}
	});

	return { projects };
};
