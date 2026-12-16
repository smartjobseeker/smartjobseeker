/**
 * A role's projects as a document prints them, under the role: a line with the
 * project's name, the applicant's part in it and its dates, then its
 * description and its outcome. Shared by the built-in layout
 * (ProfileDisplay) and the template renderer (StructuredResume), so the two
 * print the same parts of a project.
 *
 * Which projects print is each project's own Resume and CV switches and a
 * version's tags, as for any row (`OVERRIDE_ENTITIES.roleProject`); a template
 * can leave the whole part out (`DocumentSections.roleProjects`).
 */
import { formatDateRangeCompact } from './tools/date-utils.ts';

export interface DocumentRoleProject {
	name: string | null;
	project_role?: string | null;
	start_date?: string | null;
	end_date?: string | null;
	description?: string | null;
	outcome?: string | null;
	tags?: string[] | unknown;
}

/** "Name | Part | Dates", leaving out what is empty. */
export function roleProjectLine(project: DocumentRoleProject, presentLabel: string): string {
	return [
		project.name,
		project.project_role,
		formatDateRangeCompact(project.start_date ?? null, project.end_date ?? null, presentLabel)
	]
		.filter(Boolean)
		.join(' | ');
}

/** What came of the project, trimmed; empty prints nothing. */
export function roleProjectOutcome(project: DocumentRoleProject): string {
	return (project.outcome ?? '').trim();
}
