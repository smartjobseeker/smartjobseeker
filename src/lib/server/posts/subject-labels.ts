/**
 * What a post's subject is called on the public site, read off the tree the
 * site renders rather than off the database rows.
 *
 * A post names a role or a project by id, and the rows behind those ids carry
 * the employer's real name. The site may not: an anonymous version prints an
 * employer as a description, a version can hide a role, and a site with a
 * private CV page keeps the career off its public half. Reading labels from
 * that same tree means a post's "about" line never names what the site around
 * it leaves out. A subject the tree does not show gets no label at all.
 *
 * A story is never a public subject: it is interview prep.
 */

import { siteLists } from '#lib/components/PortfolioSite/site-lists.ts';

/** Labels keyed `role:<id>`, `role_project:<id>`, `side_project:<id>`. Plain, so a load can return it. */
export type SubjectLabels = Record<string, string>;

/**
 * Labels for every role and project the page tree shows. `tree` is what the
 * page renders: pageProfile's result, cut to the public half where the site
 * has one, and `versionId` the version it renders.
 */
// eslint-disable-next-line @typescript-eslint/no-explicit-any -- the page tree, loose for the reason PortfolioSite gives
export function subjectLabels(tree: any, versionId: number | null): SubjectLabels {
	const lists = siteLists(tree, versionId);
	const labels: SubjectLabels = {};
	for (const role of lists.work) {
		const label = [role.position, role.name].filter(Boolean).join(' at ');
		if (label) labels[`role:${role.id}`] = label;
	}
	for (const project of lists.roleProjects) {
		if (project.name) labels[`role_project:${project.id}`] = String(project.name);
	}
	for (const project of lists.sideProjects) {
		if (project.name) labels[`side_project:${project.id}`] = String(project.name);
	}
	return labels;
}

interface PostSubjectIds {
	work_experience_project_id: number | null;
	side_project_id: number | null;
	work_experience_id: number | null;
}

/**
 * The key of a post's subject, `role_project:<id>` and so on, when the site
 * shows that subject; null otherwise. The most specific subject wins. Pure.
 */
export function subjectKeyFor(post: PostSubjectIds, labels: SubjectLabels): string | null {
	const keys = [
		post.work_experience_project_id && `role_project:${post.work_experience_project_id}`,
		post.side_project_id && `side_project:${post.side_project_id}`,
		post.work_experience_id && `role:${post.work_experience_id}`
	];
	return keys.find((key): key is string => !!key && !!labels[key]) ?? null;
}

/** A post's subject as the site may name it, or null. Pure. */
export function labelFor(post: PostSubjectIds, labels: SubjectLabels): string | null {
	const key = subjectKeyFor(post, labels);
	return key ? labels[key] : null;
}
