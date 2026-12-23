/**
 * Every item of the profile, and whether a version prints it.
 */
import { and, eq } from 'drizzle-orm';
import { dbDirect as db } from '#lib/server/db/index.ts';
import {
	applications,
	profile_version_overrides,
	profile_versions
} from '#lib/server/db/schema.ts';
import { getProfileByIdentifier } from '#lib/server/profile/default.ts';
import { createProfileFilter } from '#lib/components/ProfileDisplay/profile-filter.ts';
import { OVERRIDE_ENTITIES } from '#lib/version-overrides.ts';
import type { Candidate, ItemGroup, ItemRow } from '#lib/tailoring.ts';
import { loadSkillWords, versionChain, wordsToPrint } from '#lib/server/profile/skill-words.ts';
import { documentSectionsFor } from '#lib/server/profile/resume-templates.ts';
import {
	heldBackByTemplate,
	isHiddenFromDocuments,
	REFERENCE_TAGS
} from '#lib/profile-visibility.ts';
import { type ProfileRow, text, asStringArray, refKey, yearOf } from './shared';
import { buildCandidates, scoreCandidates } from './candidates';

/**
 * What one document prints of the items the panel lists beyond the run's
 * candidates: every role, every skill group and skill, and every education
 * entry. Asked of the same filter the renderer uses, for the reason the
 * candidates are: a panel that disagreed with the page would be worse than no
 * panel.
 *
 * A skill's answer is its own, not its group's. The group is a switch of its
 * own in the panel, and "what prints once I put the group back" is the thing an
 * applicant looking at a hidden group wants to see.
 */
export function printedByFilter(profile: ProfileRow, docType: string, versionSlug: string) {
	const { filterOnTags, filterReferences } = createProfileFilter(
		(profile.profile_versions ?? []) as never,
		docType,
		null,
		versionSlug
	);
	const idsOf = (list: Array<{ id: number }>) => new Set(list.map((item) => item.id));
	const groups = profile.tech_skill_categories ?? [];
	return {
		roles: idsOf(filterOnTags(profile.work_experiences ?? [], OVERRIDE_ENTITIES.workExperience)),
		categories: idsOf(filterOnTags(groups, OVERRIDE_ENTITIES.skillCategory)),
		skills: idsOf(
			groups.flatMap((group) => filterOnTags(group.tech_skills ?? [], OVERRIDE_ENTITIES.skill))
		),
		education: idsOf(filterOnTags(profile.educations ?? [], OVERRIDE_ENTITIES.education)),
		references: idsOf(filterReferences(profile.references ?? []))
	};
}

/** A referee as the References page names one: who, then their role. */
export function referenceLabel(entry: {
	id: number;
	author?: unknown;
	author_position?: unknown;
}): string {
	return (
		[text(entry.author), text(entry.author_position)].filter(Boolean).join(', ') ||
		`reference ${entry.id}`
	);
}

/** An education entry as the applicant reviews it: what, then where. */
export function educationLabel(entry: {
	id: number;
	area?: unknown;
	study_type?: unknown;
	institution?: unknown;
}): string {
	const what = text(entry.area) || text(entry.study_type);
	return [what, text(entry.institution)].filter(Boolean).join(' at ') || `education ${entry.id}`;
}

/**
 * Every item a document could print, with whether it does and why.
 *
 * The diff answers "what did tailoring change"; this answers "what is on it",
 * which is the question you have to answer to change something tailoring did
 * NOT decide about. Those were unreachable: an item nobody surfaced and nobody
 * dropped left no row anywhere, so the only way to reach it was to go and edit
 * the tags on your profile — which changes every job that uses that version,
 * the one thing a per-job document exists to avoid.
 *
 * Skills and education are the clearest case. A run never drops a single skill
 * and never touches an education entry, so for most of them this panel is the
 * only per-job control there is.
 *
 * It reads the same three layers the renderer does, in the same order, through
 * the same filter: the item's tags, the version's, and the override sidecar.
 * Nothing here re-derives visibility — a panel that disagreed with the document
 * would be worse than no panel.
 */
export async function versionItemStates(opts: {
	profileId: number;
	applicationId: number | null;
	docType: string;
	versionSlug: string;
	/**
	 * The version `versionSlug` builds on, which every row's `baseOn` answers
	 * about. Omit it when the document described is itself the base (a library
	 * version nothing has tailored yet); pass null when a tailored version's base
	 * can't be resolved, and then no row claims to know.
	 */
	baseSlug?: string | null;
}): Promise<ItemGroup[]> {
	const { profileId, applicationId, docType, versionSlug } = opts;
	const baseSlug = opts.baseSlug === undefined ? versionSlug : opts.baseSlug;

	const profile = await getProfileByIdentifier(profileId);
	if (!profile) return [];

	// The job is optional: without one there are no scores and no required
	// skills, and the panel is still the only place to see what prints.
	const application = applicationId
		? await db.query.applications.findFirst({
				where: and(eq(applications.id, applicationId), eq(applications.profile_id, profileId)),
				with: {
					job: {
						columns: {
							id: true,
							title: true,
							job_description: true,
							skills_required: true,
							skills_preferred: true,
							responsibilities: true
						}
					}
				}
			})
		: null;
	const job = application?.job ?? null;
	const requiredSkills = job ? asStringArray(job.skills_required) : [];
	// The template belongs to "which document" as much as the type and the
	// version do, and this panel exists to agree with the document: on a template
	// that prints a role's TECH line, a required skill named there is already
	// showing, and saying otherwise would have the panel argue with the page.
	const sections = await documentSectionsFor(profileId, application?.cv_template_sent);

	const built = buildCandidates(profile, docType, versionSlug, requiredSkills, undefined, sections);
	const printed = printedByFilter(profile, docType, versionSlug);

	// The same two questions asked of the base, so a decision can be told apart
	// from a change: a toggle that puts an item back the way the base has it is
	// recorded, but it is not something the document gained or lost.
	const baseBuilt =
		baseSlug === null
			? []
			: baseSlug === versionSlug
				? built
				: buildCandidates(profile, docType, baseSlug, requiredSkills, undefined, sections);
	const basePrinted =
		baseSlug === null
			? null
			: baseSlug === versionSlug
				? printed
				: printedByFilter(profile, docType, baseSlug);
	// A bullet's own answer rather than its role's: an override names the bullet,
	// so whether it agrees with the base is a question about the bullet.
	const baseVisible = new Map(
		baseBuilt.map((c) => [refKey(c), c.visibleIfParentShown ?? c.visible])
	);

	let scoreOf = new Map<string, number>();
	if (job) {
		const query = {
			text: [
				text(job.title),
				text(job.job_description),
				asStringArray(job.responsibilities).join('\n')
			]
				.filter(Boolean)
				.join('\n'),
			skills: [...requiredSkills, ...asStringArray(job.skills_preferred)]
		};
		if (query.text || query.skills.length > 0) {
			const { candidates } = await scoreCandidates(
				profileId,
				buildCandidates(profile, 'resume', '', requiredSkills),
				query,
				{ unitType: 'job_query', unitId: job.id }
			);
			scoreOf = new Map(candidates.map((c) => [refKey(c), c.score]));
		}
	}

	// What the override sidecar says, so a row can name who decided and why.
	// Only a version that HAS one — a library version's items are all "base".
	const version = await db.query.profile_versions.findFirst({
		where: and(eq(profile_versions.profile_id, profileId), eq(profile_versions.slug, versionSlug)),
		columns: { id: true }
	});
	const overrides = version
		? await db.query.profile_version_overrides.findMany({
				where: eq(profile_version_overrides.version_id, version.id),
				columns: { entity_type: true, entity_id: true, action: true, reason: true, source: true }
			})
		: [];
	const overrideOf = new Map(overrides.map((o) => [`${o.entity_type}:${o.entity_id}`, o]));

	function describe(candidate: Candidate, stripPrefix = ''): ItemRow {
		const key = refKey(candidate);
		const override = overrideOf.get(key);
		const row: ItemRow = {
			entityType: candidate.entityType,
			entityId: candidate.entityId,
			// The group already names the role; repeating it in every row is noise.
			label:
				stripPrefix && candidate.label.startsWith(`${stripPrefix}: `)
					? candidate.label.slice(stripPrefix.length + 2)
					: candidate.label,
			on: candidate.visible,
			baseOn: baseVisible.get(key),
			reason: '',
			source: 'base',
			score: scoreOf.get(key) ?? null
		};
		if (override) {
			row.source = override.source === 'user' ? 'user' : 'tailoring';
			row.reason = text(override.reason);
			return row;
		}
		// No override: the tags decided, and which tag it was changes what the
		// applicant would do about it. Except when the parent is what holds it
		// back — the group says that once, and repeating it per row would name the
		// wrong tag as well as the wrong fix.
		if (!candidate.visible && candidate.parentVisible !== false) {
			row.reason = candidate.templateHeldBack
				? `only on your ${docType === 'cv' ? 'resume' : 'CV'}`
				: 'not on this version';
		}
		return row;
	}

	/**
	 * A row for an item that is not a candidate: a skill no job requires, or an
	 * education entry. Same precedence as `describe` — an override says who
	 * decided and why, and without one the tags did.
	 */
	function describeItem(item: {
		entityType: string;
		entityId: number;
		label: string;
		tags: unknown;
		on: boolean;
		baseOn: boolean | undefined;
		parentOn: boolean;
	}): ItemRow {
		const key = `${item.entityType}:${item.entityId}`;
		const tags = asStringArray(item.tags);
		const row: ItemRow = {
			entityType: item.entityType,
			entityId: item.entityId,
			label: item.label,
			on: item.on,
			baseOn: item.baseOn,
			reason: '',
			source: 'base',
			score: scoreOf.get(key) ?? null,
			profileOnly: isHiddenFromDocuments(tags)
		};
		const override = overrideOf.get(key);
		if (override) {
			row.source = override.source === 'user' ? 'user' : 'tailoring';
			row.reason = text(override.reason);
			return row;
		}
		if (!item.on && item.parentOn) {
			row.reason = isHiddenFromDocuments(tags)
				? 'kept off your documents'
				: heldBackByTemplate(tags, docType)
					? `only on your ${docType === 'cv' ? 'resume' : 'CV'}`
					: 'not on this version';
		}
		return row;
	}

	// Bullets first, then the role's TECH line — the order the role renders in,
	// and the order that keeps a long tech list from burying the prose above it.
	// Technologies are here at all because the run now decides about them: an
	// item nobody can reach is one whose only fix is editing the shared profile,
	// which changes every job that uses this version.
	const byParent = new Map<number, Candidate[]>();
	const roleParts = [
		OVERRIDE_ENTITIES.achievement,
		OVERRIDE_ENTITIES.roleProject,
		OVERRIDE_ENTITIES.technology
	];
	for (const type of roleParts) {
		for (const candidate of built) {
			if (candidate.entityType !== type) continue;
			if (candidate.parentId === null) continue;
			const list = byParent.get(candidate.parentId) ?? [];
			list.push(candidate);
			byParent.set(candidate.parentId, list);
		}
	}

	const groups: ItemGroup[] = [];
	for (const role of profile.work_experiences ?? []) {
		const title = [role.position, role.name].filter(Boolean).join(' at ') || `role ${role.id}`;
		const rows = (byParent.get(role.id) ?? []).map((c) => describe(c, title));
		if (rows.length === 0 && printed.roles.has(role.id)) continue;
		groups.push({
			key: `${OVERRIDE_ENTITIES.workExperience}:${role.id}`,
			section: 'experience',
			entityType: OVERRIDE_ENTITIES.workExperience,
			entityId: role.id,
			title,
			subtitle:
				[yearOf(role.start_date), role.end_date ? yearOf(role.end_date) : 'now']
					.filter(Boolean)
					.join(' – ') || null,
			on: printed.roles.has(role.id),
			baseOn: basePrinted?.roles.has(role.id),
			rows
		});
	}

	// A template without the section gives them no candidates, so there is
	// nothing to switch: a switch that changes nothing on the page reads as a
	// broken one. The group stays to say why the projects are not listed.
	const projects = built.filter((c) => c.entityType === OVERRIDE_ENTITIES.sideProject);
	const leftOut = !sections.sideProjects && (profile.side_projects ?? []).length > 0;
	if (projects.length > 0 || leftOut) {
		groups.push({
			key: 'side-projects',
			section: 'projects',
			entityType: null,
			entityId: null,
			title: 'Side projects',
			subtitle: null,
			on: sections.sideProjects,
			note: leftOut
				? "This template doesn't print side projects. Pick one that does to put them on."
				: null,
			rows: projects.map((c) => describe(c))
		});
	}

	// The words this document carries for skills the profile holds under another
	// name, by the rule the renderer appends them by: see skill-words.ts. Its own
	// words can be taken off here; ones a base version carries only say so.
	const chain = version ? versionChain(profile.profile_versions ?? [], version.id) : [];
	const words = await loadSkillWords(profileId, chain);
	const printedSkillNames = new Set(
		(profile.tech_skill_categories ?? [])
			.filter((category) => printed.categories.has(category.id))
			.flatMap((category) => category.tech_skills ?? [])
			.filter((skill) => printed.skills.has(skill.id))
			.map((skill) => text(skill.name).toLowerCase())
			.filter(Boolean)
	);
	const printingWords = new Set(
		wordsToPrint(words, printedSkillNames, printed.categories).map((word) => word.id)
	);

	// Every skill, not just the ones a job requires. Those are the only skills a
	// run can reach, so the rest had no per-job control anywhere.
	for (const category of profile.tech_skill_categories ?? []) {
		const skills = category.tech_skills ?? [];
		const groupWords = words.filter((word) => word.categoryId === category.id);
		if (skills.length === 0 && groupWords.length === 0) continue;
		const on = printed.categories.has(category.id);
		groups.push({
			key: `${OVERRIDE_ENTITIES.skillCategory}:${category.id}`,
			section: 'skills',
			entityType: OVERRIDE_ENTITIES.skillCategory,
			entityId: category.id,
			title: text(category.name) || 'Skills',
			subtitle: null,
			on,
			baseOn: basePrinted?.categories.has(category.id),
			rows: skills.map((skill) =>
				describeItem({
					entityType: OVERRIDE_ENTITIES.skill,
					entityId: skill.id,
					label: text(skill.name) || `skill ${skill.id}`,
					tags: skill.tags,
					on: printed.skills.has(skill.id),
					baseOn: basePrinted?.skills.has(skill.id),
					parentOn: on
				})
			),
			words: groupWords.map((word) => ({
				id: word.id,
				name: word.name,
				reason: text(word.reason),
				on: printingWords.has(word.id),
				inherited: word.versionId !== version?.id,
				beforeSkillId: word.beforeSkillId
			}))
		});
	}

	const educations = profile.educations ?? [];
	if (educations.length > 0) {
		groups.push({
			key: 'education',
			section: 'education',
			entityType: null,
			entityId: null,
			title: 'Education',
			subtitle: null,
			on: true,
			rows: educations.map((entry) =>
				describeItem({
					entityType: OVERRIDE_ENTITIES.education,
					entityId: entry.id,
					label: educationLabel(entry),
					tags: entry.tags,
					on: printed.education.has(entry.id),
					baseOn: basePrinted?.education.has(entry.id),
					parentOn: true
				})
			)
		});
	}

	// No run decides about a reference and they carry no tags, so this switch is
	// the only way one gets onto a resume: for the job that asks for references
	// with the application rather than later. Their rule stands in for tags, so
	// a resume's rows read "only on your CV" like any CV-only item.
	const referees = profile.references ?? [];
	if (referees.length > 0) {
		groups.push({
			key: 'references',
			section: 'references',
			entityType: null,
			entityId: null,
			title: 'References',
			subtitle: null,
			on: true,
			rows: referees.map((entry) =>
				describeItem({
					entityType: OVERRIDE_ENTITIES.reference,
					entityId: entry.id,
					label: referenceLabel(entry),
					tags: REFERENCE_TAGS,
					on: printed.references.has(entry.id),
					baseOn: basePrinted?.references.has(entry.id),
					parentOn: true
				})
			)
		});
	}

	return groups;
}
