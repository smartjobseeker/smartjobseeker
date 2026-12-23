/**
 * Reading back what was decided for a version, in words the resume page can show.
 */
import { and, asc, eq, inArray } from 'drizzle-orm';
import { dbDirect as db } from '#lib/server/db/index.ts';
import {
	education,
	job_matches,
	profile_field_variants,
	profile_version_overrides,
	references,
	side_projects,
	tech_skill_categories,
	tech_skills,
	work_experience_achievements,
	work_experience_projects,
	work_experience_technologies,
	work_experiences
} from '#lib/server/db/schema.ts';
import { OVERRIDE_ENTITIES } from '#lib/version-overrides.ts';
import { toFieldVariant, variantFieldLabel, variantPreview } from '#lib/field-variants.ts';
import { asStringArray, text } from './shared';
import { educationLabel, referenceLabel } from './item-states';

/**
 * What the stored match concluded about this job — the parts a document can be
 * held to account against. `explain` writes the match's text first when Jev
 * scored it and it has none yet, for a caller that shows the gaps.
 *
 * `matched` matters here because the matcher is semantic and the document is
 * literal: it counts "SQL" through MySQL and PostgreSQL, so a required skill can
 * be *credited* to the applicant while the word appears nowhere on what they
 * send. Neither the exact-name join nor the score can see that on its own.
 */
export async function jobMatchRead(
	profileId: number,
	jobId: number,
	{ explain = false }: { explain?: boolean } = {}
): Promise<{ gaps: string[]; matched: string[]; details: unknown }> {
	const match = await db.query.job_matches.findFirst({
		where: and(eq(job_matches.profile_id, profileId), eq(job_matches.job_id, jobId)),
		columns: {
			gaps: true,
			matched_skills: true,
			matched_skill_details: true,
			match_summary: true,
			skip_reason: true
		}
	});
	let gaps = match?.gaps;
	// A match Jev scored has no gaps until its text is written, which happens
	// when the job is first opened (needsExplanation in
	// ai-chat/match-explanation.ts). With `explain`, a missing text is written
	// here instead, once. Imported when needed, so a read that never writes
	// does not load the prompt machinery.
	if (explain && match && match.skip_reason == null && match.match_summary == null) {
		try {
			const { ensureMatchExplanation } = await import('../../ai-chat/match-explanation');
			gaps = (await ensureMatchExplanation(profileId, jobId))?.gaps ?? gaps;
		} catch (error) {
			console.warn(`[tailor] could not write the match text for job ${jobId}:`, error);
		}
	}
	return {
		gaps: asStringArray(gaps).slice(0, 6),
		matched: asStringArray(match?.matched_skills),
		// How each credited skill was reached, for "credited through Sentry".
		// Unvalidated json, null on rows scored before the column existed; read
		// it with provenanceFor.
		details: match?.matched_skill_details ?? null
	};
}

/** Every decision on one version, newest first, for the review panel. */
export async function decisionsForVersion(versionId: number) {
	return db.query.profile_version_overrides.findMany({
		where: eq(profile_version_overrides.version_id, versionId),
		orderBy: asc(profile_version_overrides.id)
	});
}

export interface DescribedDecision {
	id: number;
	entityType: string;
	entityId: number;
	action: string;
	reason: string | null;
	sort: number | null;
	source: string;
	/** The applicant's own words for the thing being decided about. */
	label: string;
	/**
	 * Where that text lives, when the text alone doesn't place it. A bullet is
	 * one line out of a role and reads like any other; which job it belongs to
	 * is most of what tells you whether hiding it was right.
	 */
	context: string | null;
}

/**
 * Override rows with the item text filled in.
 *
 * The sidecar stores ids, but a review panel showing "exclude
 * work_experience_achievement 412" asks the applicant to audit a decision they
 * cannot see. Rows whose item has since been deleted are dropped rather than
 * shown as a blank — the cascade already made them meaningless.
 */
export async function describeOverrides(
	rows: Array<{
		id: number;
		entity_type: string;
		entity_id: number;
		action: string;
		reason: string | null;
		sort: number | null;
		source: string;
	}>
): Promise<DescribedDecision[]> {
	const idsOf = (type: string) =>
		rows.filter((r) => r.entity_type === type).map((r) => r.entity_id);

	const [
		achievements,
		projects,
		roleProjects,
		skills,
		groups,
		technologies,
		wordings,
		schooling,
		referees
	] = await Promise.all([
		idsOf(OVERRIDE_ENTITIES.achievement).length
			? db.query.work_experience_achievements.findMany({
					where: inArray(work_experience_achievements.id, idsOf(OVERRIDE_ENTITIES.achievement)),
					columns: { id: true, description: true, work_experience_id: true }
				})
			: [],
		idsOf(OVERRIDE_ENTITIES.sideProject).length
			? db.query.side_projects.findMany({
					where: inArray(side_projects.id, idsOf(OVERRIDE_ENTITIES.sideProject)),
					columns: { id: true, name: true }
				})
			: [],
		idsOf(OVERRIDE_ENTITIES.roleProject).length
			? db.query.work_experience_projects.findMany({
					where: inArray(work_experience_projects.id, idsOf(OVERRIDE_ENTITIES.roleProject)),
					columns: { id: true, name: true, work_experience_id: true }
				})
			: [],
		idsOf(OVERRIDE_ENTITIES.skill).length
			? db.query.tech_skills.findMany({
					where: inArray(tech_skills.id, idsOf(OVERRIDE_ENTITIES.skill)),
					columns: { id: true, name: true }
				})
			: [],
		idsOf(OVERRIDE_ENTITIES.skillCategory).length
			? db.query.tech_skill_categories.findMany({
					where: inArray(tech_skill_categories.id, idsOf(OVERRIDE_ENTITIES.skillCategory)),
					columns: { id: true, name: true },
					with: { tech_skills: { columns: { name: true } } }
				})
			: [],
		idsOf(OVERRIDE_ENTITIES.technology).length
			? db.query.work_experience_technologies.findMany({
					where: inArray(work_experience_technologies.id, idsOf(OVERRIDE_ENTITIES.technology)),
					columns: { id: true, name: true, work_experience_id: true }
				})
			: [],
		idsOf(OVERRIDE_ENTITIES.fieldVariant).length
			? db.query.profile_field_variants.findMany({
					where: inArray(profile_field_variants.id, idsOf(OVERRIDE_ENTITIES.fieldVariant)),
					columns: {
						id: true,
						profile_id: true,
						entity_type: true,
						entity_id: true,
						field: true,
						label: true,
						value: true
					}
				})
			: [],
		// Reachable from the item panel now, so a toggle on one has to be
		// reviewable: a row with no label is dropped below.
		idsOf(OVERRIDE_ENTITIES.education).length
			? db.query.education.findMany({
					where: inArray(education.id, idsOf(OVERRIDE_ENTITIES.education)),
					columns: { id: true, area: true, study_type: true, institution: true }
				})
			: [],
		idsOf(OVERRIDE_ENTITIES.reference).length
			? db.query.references.findMany({
					where: inArray(references.id, idsOf(OVERRIDE_ENTITIES.reference)),
					columns: { id: true, author: true, author_position: true }
				})
			: []
	]);

	// One more round-trip, for the roles: a bullet needs the role it sits under
	// to be identifiable, and a run can now decide about a role itself — the
	// biggest change it can make, and the one that would have gone unlisted,
	// because a row with no label is dropped at the end of this function.
	const roleIds = [
		...new Set([
			...achievements.map((a) => a.work_experience_id).filter(Boolean),
			...roleProjects.map((p) => p.work_experience_id).filter(Boolean),
			// A dropped technology is one word, and the word alone does not say
			// which line it left — a profile can list Docker under three roles.
			...technologies.map((t) => t.work_experience_id).filter(Boolean),
			// A wording for a role's title says nothing about which role without it.
			...wordings.filter((w) => w.entity_type === 'work_experience').map((w) => w.entity_id),
			...idsOf(OVERRIDE_ENTITIES.workExperience)
		])
	];
	const roles = roleIds.length
		? await db.query.work_experiences.findMany({
				where: inArray(work_experiences.id, roleIds as number[]),
				columns: { id: true, position: true, name: true }
			})
		: [];
	const roleLabels = new Map(
		roles.map((r) => [r.id, [text(r.position), text(r.name)].filter(Boolean).join(' at ')])
	);
	const roleNames = new Map(roles.map((r) => [r.id, r.name]));

	const labels = new Map<string, string>();
	const contexts = new Map<string, string>();
	for (const role of roles) {
		const label = roleLabels.get(role.id);
		if (label) labels.set(`${OVERRIDE_ENTITIES.workExperience}:${role.id}`, label);
	}
	for (const a of achievements) {
		labels.set(`${OVERRIDE_ENTITIES.achievement}:${a.id}`, text(a.description));
		const role = roleLabels.get(a.work_experience_id);
		if (role) contexts.set(`${OVERRIDE_ENTITIES.achievement}:${a.id}`, role);
	}
	for (const p of projects) {
		labels.set(`${OVERRIDE_ENTITIES.sideProject}:${p.id}`, text(p.name));
	}
	for (const p of roleProjects) {
		labels.set(`${OVERRIDE_ENTITIES.roleProject}:${p.id}`, text(p.name) || `project ${p.id}`);
		const role = p.work_experience_id === null ? undefined : roleLabels.get(p.work_experience_id);
		if (role) contexts.set(`${OVERRIDE_ENTITIES.roleProject}:${p.id}`, role);
	}
	for (const s of skills) {
		labels.set(`${OVERRIDE_ENTITIES.skill}:${s.id}`, text(s.name));
	}
	for (const t of technologies) {
		// The role is the context, so a diff listing eight of these groups them by
		// the line they left rather than reading as eight loose words.
		labels.set(`${OVERRIDE_ENTITIES.technology}:${t.id}`, text(t.name));
		const role = roleLabels.get(t.work_experience_id);
		if (role) contexts.set(`${OVERRIDE_ENTITIES.technology}:${t.id}`, role);
	}
	for (const g of groups) {
		// The whole list, because what is leaving the page is the list, and a bare
		// "Frontend" asks the applicant to go and look it up before deciding.
		const names = (g.tech_skills ?? []).map((s) => text(s.name)).filter(Boolean);
		labels.set(`${OVERRIDE_ENTITIES.skillCategory}:${g.id}`, text(g.name) || 'Skills');
		if (names.length > 0) {
			contexts.set(`${OVERRIDE_ENTITIES.skillCategory}:${g.id}`, names.join(', '));
		}
	}

	for (const entry of schooling) {
		labels.set(`${OVERRIDE_ENTITIES.education}:${entry.id}`, educationLabel(entry));
	}

	for (const entry of referees) {
		labels.set(`${OVERRIDE_ENTITIES.reference}:${entry.id}`, referenceLabel(entry));
	}

	for (const row of wordings) {
		const w = toFieldVariant(row);
		// The field it varies, then the applicant's name for this wording: "your
		// Professional Summary, Backend-leaning". The label alone would be the
		// name, which says nothing about what changed on the page. A role's title
		// names the employer too — "Position at Initech" — since several roles can
		// each have a wording of the same name.
		const employer = w.entity === 'work_experience' ? text(roleNames.get(w.entity_id)) : '';
		const field = variantFieldLabel(w.entity, w.field);
		labels.set(
			`${OVERRIDE_ENTITIES.fieldVariant}:${w.id}`,
			`${employer ? `${field} at ${employer}` : field} — ${text(w.label) || 'Alternative'}`
		);
		// The wording itself is the context, because the decision IS the text:
		// unlike a dropped bullet, nothing else on the page shows what was
		// chosen, and a diff that named it without quoting it could not be
		// checked.
		contexts.set(`${OVERRIDE_ENTITIES.fieldVariant}:${w.id}`, variantPreview(text(w.value), 200));
	}

	return rows
		.map((row) => ({
			id: row.id,
			entityType: row.entity_type,
			entityId: row.entity_id,
			action: row.action,
			reason: row.reason,
			sort: row.sort,
			source: row.source,
			label: labels.get(`${row.entity_type}:${row.entity_id}`) ?? '',
			context: contexts.get(`${row.entity_type}:${row.entity_id}`) ?? null
		}))
		.filter((row) => row.label);
}
