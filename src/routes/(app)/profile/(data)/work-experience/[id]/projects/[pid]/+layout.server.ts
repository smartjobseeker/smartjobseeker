/**
 * One project of a role — everything both of its tabs need.
 *
 * The project used to be an accordion row inside the role's page, which loaded
 * every project's technologies and documents to render one of them. A project
 * with its own route loads its own row, and the role's page is left listing
 * names.
 *
 * Loaded in the layout rather than the page because the header and the tab bar
 * are the layout's, and the Details tab has no query of its own beyond this.
 */

import type { LayoutServerLoad } from './$types';
import { redirect } from '@sveltejs/kit';
import { projectDetailDep } from '#lib/project-detail.ts';
import { listGallery } from '#lib/server/media/gallery.ts';
import { dbDirect as db } from '#lib/server/db/index.ts';
import { and, asc, count, eq } from 'drizzle-orm';
import {
	profile_document_projects,
	related_links,
	work_experience_project_technologies,
	work_experience_projects
} from '#lib/server/db/schema.ts';
import { getEntityMediaUrl } from '#lib/utils/entity-media-url.ts';

export const load: LayoutServerLoad = async ({ params, parent, depends }) => {
	const layoutData = await parent();

	if (!layoutData.selectedProfile) {
		redirect(302, '/home');
	}

	const experienceId = parseInt(params.id);
	const projectId = parseInt(params.pid);
	if (isNaN(experienceId) || isNaN(projectId)) {
		redirect(302, '/profile/work-experience');
	}

	// Nothing this load reads changes as the user moves between the tabs, so
	// SvelteKit rightly keeps its result — and the Details tab, which has no load
	// of its own, would be rebuilt from a row that predates its own saves. The
	// tab invalidates this after each write. See `projectDetailDep`.
	depends(projectDetailDep('work_experience_project', projectId));

	// The role is matched too, not just the project: a project id that belongs to
	// a different role would otherwise render under this role's header and back
	// link, with a breadcrumb that lies about where its edits are going.
	const project = await db.query.work_experience_projects.findFirst({
		where: and(
			eq(work_experience_projects.id, projectId),
			eq(work_experience_projects.work_experience_id, experienceId)
		),
		with: {
			work_experience: {
				columns: { id: true, name: true, position: true, profile_id: true }
			},
			work_experience_project_technologies: {
				orderBy: asc(work_experience_project_technologies.sort)
			}
		}
	});

	if (!project || project.work_experience?.profile_id !== layoutData.selectedProfile.id) {
		redirect(302, `/profile/work-experience/${experienceId}`);
	}

	// How much is on the Materials tab: the sources for the Details tab's
	// pointer, and those with the related links and screenshots for the tab's
	// label. Counts: the files and links load in the tab that renders them.
	const [{ sourceCount }] = await db
		.select({ sourceCount: count() })
		.from(profile_document_projects)
		.where(eq(profile_document_projects.work_experience_project_id, project.id));
	const [{ linkCount }] = await db
		.select({ linkCount: count() })
		.from(related_links)
		.where(eq(related_links.work_experience_project_id, project.id));

	const images = await listGallery('work_experience_project', project.id);

	return {
		project,
		experience: project.work_experience,
		profileId: layoutData.selectedProfile.id,
		sourceCount,
		materialCount: sourceCount + linkCount + images.length,
		logoUrl: getEntityMediaUrl(project.logo_id),
		images
	};
};
