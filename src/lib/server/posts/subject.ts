/**
 * What a post is about, read for the AI editor and the portfolio.
 *
 * A post may name a role, a role's project, a side project or a story. This
 * module turns those links into two things: a short label ("Payments
 * migration at Acme Corp") and, for the editor, the applicant's own words
 * about it (the story's STAR text, the project's description), which is
 * material a post may be drafted from. See the prompt rule in
 * prompt-templates.ts: the gate is the applicant's own words.
 */

import { eq } from 'drizzle-orm';
import { dbDirect as db } from '#lib/server/db/index.ts';
import { posts } from '#lib/server/db/schema.ts';
import { serializeStarMarkdown } from '#lib/interview/star.ts';

export interface PostSubjectView {
	/** What a person would call it; null when the post names nothing. */
	label: string | null;
	/** The applicant's own text about it, for the editor; "" when there is none. */
	material: string;
}

/** Read a post's subject links into a label and the applicant's text about it. */
export async function readPostSubject(postId: number): Promise<PostSubjectView> {
	const row = await db.query.posts.findFirst({
		where: eq(posts.id, postId),
		columns: { id: true },
		with: {
			work_experience: { columns: { position: true, name: true, summary: true } },
			work_experience_project: {
				columns: { name: true, description: true },
				with: {
					work_experience: { columns: { name: true } },
					achievements: {
						columns: { description: true },
						orderBy: (t, { asc }) => asc(t.sort)
					}
				}
			},
			side_project: { columns: { name: true, summary: true } },
			story: {
				columns: {
					title: true,
					situation: true,
					task: true,
					action: true,
					result: true,
					reflection: true
				}
			}
		}
	});
	if (!row) return { label: null, material: '' };

	const labels: string[] = [];
	const material: string[] = [];

	if (row.story) {
		labels.push(row.story.title?.trim() || 'a STAR story');
		const star = serializeStarMarkdown(row.story);
		if (star.trim()) material.push(`### Their STAR story "${row.story.title ?? ''}"\n\n${star}`);
	}
	const project = row.work_experience_project;
	if (project?.name) {
		const at = project.work_experience?.name;
		labels.push(at ? `${project.name} at ${at}` : project.name);
		const text = [project.description, ...project.achievements.map((a) => a.description)]
			.filter((t) => t?.trim())
			.join('\n\n');
		if (text) material.push(`### Their notes on the project "${project.name}"\n\n${text}`);
	}
	if (row.side_project?.name) {
		labels.push(row.side_project.name);
		if (row.side_project.summary?.trim()) {
			material.push(
				`### Their notes on the side project "${row.side_project.name}"\n\n${row.side_project.summary}`
			);
		}
	}
	const role = row.work_experience;
	if (role) {
		labels.push([role.position, role.name].filter(Boolean).join(' at '));
		if (role.summary?.trim()) {
			material.push(`### Their summary of the role at ${role.name}\n\n${role.summary}`);
		}
	}

	return { label: labels[0] || null, material: material.join('\n\n') };
}
