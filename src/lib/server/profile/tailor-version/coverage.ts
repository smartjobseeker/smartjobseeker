/**
 * Which of the posting's terms each item covers, in its own words or another wording of it.
 */
import { and, eq, isNull } from 'drizzle-orm';
import { dbDirect as db } from '#lib/server/db/index.ts';
import { profile_version_overrides, profile_versions } from '#lib/server/db/schema.ts';
import { OVERRIDE_ENTITIES } from '#lib/version-overrides.ts';
import type { Candidate } from '#lib/tailoring.ts';
import { carriesNameLoosely } from '#lib/version-coverage.ts';
import { resolveWordings, variantTargetKey, type FieldVariant } from '#lib/field-variants.ts';
import {
	listFieldVariants,
	versionChainFor,
	wordingRowsFor
} from '#lib/server/profile/field-variants.ts';
import {
	assumedLevels,
	expandUpwardBySeed,
	resolveConcepts
} from '#lib/server/job/skill-ontology.ts';
import { careerLevel, takenForGranted } from '#lib/server/job/assumed-levels.ts';
import { normalizeSkill } from '#lib/skills.ts';
import { text } from './shared';

/**
 * What a run has to know about wordings before it chooses any, or null when the
 * profile has none to choose between.
 *
 * `standing` is the wording each target already gets from the version this one
 * builds on: what the document says without the run, and so what a variant has
 * to beat. Resolved over the BASE's chain only — the job's own generated picks
 * are about to be replaced, and comparing against them would have each run
 * defend the last one's answer.
 *
 * `locked` is every target the applicant has decided on this job's version:
 * picked by hand, typed here, or taken back off after a run picked it. The run
 * does not score those. `persistDecisions` protects a row the applicant wrote,
 * but a pick for a different wording of the same field is a different row, and
 * without this a regeneration would replace the title they chose.
 *
 * `roleSwitches` is the applicant's own on/off for a role on this version, so
 * a title is not chosen for a role they turned off here.
 */
export async function wordingContextFor(
	profileId: number,
	applicationId: number,
	baseSlug: string
): Promise<{
	standing: Map<string, FieldVariant>;
	locked: Set<string>;
	roleSwitches: Map<number, boolean>;
} | null> {
	const [tailored, base] = await Promise.all([
		db.query.profile_versions.findFirst({
			where: and(
				eq(profile_versions.profile_id, profileId),
				eq(profile_versions.application_id, applicationId)
			),
			columns: { id: true }
		}),
		baseSlug
			? db.query.profile_versions.findFirst({
					where: and(
						eq(profile_versions.profile_id, profileId),
						eq(profile_versions.slug, baseSlug),
						isNull(profile_versions.application_id)
					),
					columns: { id: true }
				})
			: null
	]);

	const variants = await listFieldVariants(profileId, {
		ofVersions: tailored ? [tailored.id] : []
	});
	if (variants.length === 0) return null;

	const baseChain = base ? await versionChainFor(profileId, base.id) : [];
	const rows = await wordingRowsFor([...(tailored ? [tailored.id] : []), ...baseChain]);

	const standing = new Map(
		[...resolveWordings(baseChain, rows, variants)].map(([key, pick]) => [key, pick.variant])
	);

	const targetOf = new Map(
		variants.map((v) => [v.id, variantTargetKey(v.entity, v.entity_id, v.field)])
	);
	const locked = new Set<string>();
	for (const row of rows) {
		if (!tailored || row.version_id !== tailored.id || row.source !== 'user') continue;
		const key = targetOf.get(row.entity_id);
		if (key) locked.add(key);
	}

	const roleSwitches = new Map<number, boolean>();
	if (tailored) {
		const switches = await db.query.profile_version_overrides.findMany({
			where: and(
				eq(profile_version_overrides.version_id, tailored.id),
				eq(profile_version_overrides.entity_type, OVERRIDE_ENTITIES.workExperience),
				eq(profile_version_overrides.source, 'user')
			),
			columns: { entity_id: true, action: true }
		});
		for (const row of switches) roleSwitches.set(row.entity_id, row.action === 'include');
	}

	return { standing, locked, roleSwitches };
}

/**
 * Skill names the profile holds outside its skills block: the technologies
 * listed against a role, against a role's projects, and against a side project,
 * and the skills listed against a certificate.
 *
 * They are the same kind of thing as a `tech_skills` row — a bare skill name —
 * and until this existed only the skills block was ever consulted, so a
 * requirement answered by a role's TECH line was answered by nothing at all.
 *
 * `scope: 'roles'` narrows to the ones a document can print, which is a role's
 * own list and nothing below it: no renderer shows a project's stack today, so
 * a name that appears only there is vocabulary, never evidence that the page
 * already says it.
 */
function heldTechnologies(
	profile: {
		work_experiences?: {
			work_experience_technologies?: { name?: unknown }[];
			work_experience_projects?: { work_experience_project_technologies?: { name?: unknown }[] }[];
		}[];
		side_projects?: { side_project_technologies?: { name?: unknown }[] }[];
		certificates?: { certificate_skills?: { name?: unknown }[] }[];
	},
	scope: 'all' | 'roles' = 'all'
): string[] {
	const roles = (profile.work_experiences ?? []).flatMap((role) => [
		...(role.work_experience_technologies ?? []).map((t) => text(t.name)),
		...(scope === 'all'
			? (role.work_experience_projects ?? []).flatMap((p) =>
					(p.work_experience_project_technologies ?? []).map((t) => text(t.name))
				)
			: [])
	]);
	if (scope === 'roles') return roles.filter(Boolean);
	return [
		...roles,
		...(profile.side_projects ?? []).flatMap((p) =>
			(p.side_project_technologies ?? []).map((t) => text(t.name))
		),
		...(profile.certificates ?? []).flatMap((c) =>
			(c.certificate_skills ?? []).map((s) => text(s.name))
		)
	].filter(Boolean);
}

/**
 * Normalised skill name → the concept slug it resolves to, for every name this
 * run might compare: the job's required skills and the applicant's own.
 *
 * One query, resolved through `resolveConcepts`, which already knows both slugs
 * and approved aliases. It exists so `buildCandidates` can stay synchronous
 * while still asking a question only the database can answer.
 *
 * A role's technologies are in it because they can be PRINTED — the concept
 * check asks whether the document already shows this skill under another name,
 * and a name with no entry here resolves to nothing and answers no.
 *
 * Empty on failure, and an empty map means the pin check compares spellings —
 * the behaviour before the graph was consulted at all.
 */
export async function conceptResolver(
	profile: Parameters<typeof heldTechnologies>[0] & {
		tech_skill_categories?: { tech_skills?: { name?: unknown }[] }[];
	},
	requiredSkills: string[]
): Promise<Map<string, string>> {
	const names = [
		...requiredSkills,
		...(profile.tech_skill_categories ?? []).flatMap((c) =>
			(c.tech_skills ?? []).map((s) => text(s.name))
		),
		...heldTechnologies(profile, 'roles')
	].filter(Boolean);
	try {
		const resolved = await resolveConcepts(names);
		return new Map([...resolved].map(([key, concept]) => [key, concept.slug]));
	} catch (err) {
		console.warn('[tailor] concepts unresolved, pinning compares spellings only:', err);
		return new Map();
	}
}

/**
 * Record, on each candidate, which of the job's required skills its own words
 * name — directly, or through the skill graph.
 *
 * ## Why the ranker cannot do this
 *
 * L1 scores how much an item READS LIKE the posting. That is the right question
 * for prose and the wrong one for a name: this job's posting is in Dutch and
 * about knowledge graphs, and the bullet *"Scaled the platform to thousands of
 * orders per minute by optimizing SQL & Python"* reads nothing like it — while
 * containing two entries from the job's own required list, spelled the same way
 * the job spells them. Cosine had no way to notice and the page budget trimmed
 * it. Naming what was asked for is a different kind of evidence from sounding
 * like it, and it needed its own pass.
 *
 * ## Why the graph, and which one
 *
 * A job requiring `SQL` is answered by a line naming `PostgreSQL`, and only the
 * ontology knows that. `expandUpwardBySeed` — upward only, keyed by which skill
 * reached what — is the traversal for it: coverage is the MATCH question, so the
 * `related` hop stays out. A MariaDB line is a reasonable suggestion for a MySQL
 * job and not an answer to a MySQL requirement.
 *
 * Both sides go through it. The walk resolves the applicant's aliases itself;
 * the job's are resolved here, or a requirement spelled as an alias meets
 * nothing. One application asks for "Large Language Models", an approved alias
 * of LLM: the walk from RAG, LangChain and prompt caching reached `llm`, this
 * looked for `largelanguagemodels`, and four of its sixteen requirements had
 * no evidence on a resume full of it. The concept's own name answers as well,
 * so a line saying "security" names an "Information Security" requirement.
 * `impliesSkill` resolves the wanted side the same way.
 *
 * ## What needs no line
 *
 * A skill taken for granted at the applicant's level in their line of work is
 * not evidence anyone reads, so it holds no line: Git for a senior developer.
 * One application required "Version Control", the only line left naming it was
 * StateKit's "open-sourced on GitHub", and keeping it cut the Smart Job Seeker
 * project. Which skills those are is reviewed data on the concept
 * (assumed-levels.ts); the skill is still asked for, ranked against and pinned
 * in the skills block, only no line is kept on its account.
 *
 * Degrades to the literal reading if the graph cannot be reached; a bullet that
 * spells the requirement out is still found, and nothing is taken for granted.
 *
 * Returns the asked skills it took for granted.
 */
export async function markCoverage(
	candidates: Candidate[],
	profile: Parameters<typeof heldTechnologies>[0] & {
		tech_skill_categories?: { tech_skills?: { name?: unknown }[] }[];
		work_experiences?: { start_date?: unknown; end_date?: unknown }[];
	},
	requiredSkills: string[],
	/**
	 * The job's nice-to-haves, which count as evidence too. They were left out
	 * on the reasoning that a bullet is kept for naming what the job cannot do
	 * without (D24), and one application is what that cost: the posting lists
	 * mentoring and coaching development teams as a plus, "Mentored junior &
	 * medior devs" was the only line saying so, and the trim cut it at 0.55.
	 * The guarantee still protects only the LAST line naming each skill, so a
	 * few more skills buy a few more protected lines, not a re-sort.
	 */
	preferredSkills: string[] = []
): Promise<string[]> {
	// Required first, so a skill on both lists keeps the required spelling.
	const asked: string[] = [];
	const seen = new Set<string>();
	for (const raw of [...requiredSkills, ...preferredSkills]) {
		const skill = raw.trim();
		if (!skill || seen.has(skill.toLowerCase())) continue;
		seen.add(skill.toLowerCase());
		asked.push(skill);
	}
	if (asked.length === 0) return [];

	// Skill asked for → the wordings that answer it. The skill's own spelling is
	// always one of them, which is what survives a graph failure.
	const answers = new Map<string, Set<string>>(asked.map((r) => [r, new Set([r])]));

	// Every wording the applicant holds, not just the ones in their skills block.
	// This is vocabulary for the graph walk and says nothing about printing: it
	// decides whether a BULLET naming Kafka counts as evidence for a streaming
	// requirement, and a profile that records Kafka only against the role where
	// it was used is the common shape, not the exception.
	const held = [
		...new Set(
			[
				...(profile.tech_skill_categories ?? []).flatMap((c) =>
					(c.tech_skills ?? []).map((s) => text(s.name))
				),
				...heldTechnologies(profile)
			].filter(Boolean)
		)
	];
	const assumed: string[] = [];
	try {
		const [reach, concepts] = await Promise.all([expandUpwardBySeed(held), resolveConcepts(asked)]);
		// Concept → the requirements it stands for. A job can list one skill
		// under two names, and each name is answered.
		const wanted = new Map<string, string[]>();
		for (const req of asked) {
			const concept = concepts.get(normalizeSkill(req));
			const slug = concept?.slug ?? normalizeSkill(req);
			wanted.set(slug, [...(wanted.get(slug) ?? []), req]);
			if (concept) answers.get(req)?.add(concept.label);
		}
		for (const name of held) {
			for (const c of reach.get(normalizeSkill(name)) ?? []) {
				for (const req of wanted.get(c.slug) ?? []) answers.get(req)?.add(name);
			}
		}

		const levels = await assumedLevels([...wanted.keys()]);
		if (levels.size > 0) {
			const heldIn = (lines: readonly string[]) =>
				held.filter((name) =>
					(reach.get(normalizeSkill(name)) ?? []).some((c) => lines.includes(c.slug))
				).length;
			const level = careerLevel(profile.work_experiences ?? []);
			for (const slug of takenForGranted(levels, level, heldIn)) {
				for (const req of wanted.get(slug) ?? []) {
					answers.delete(req);
					assumed.push(req);
				}
			}
		}
	} catch (err) {
		console.warn('[tailor] skill graph unreachable, coverage falls back to literal names:', err);
	}

	for (const candidate of candidates) {
		// Detail carries what the item says: a bullet's whole text, a project's
		// summary. The label is kept for the kinds whose name is all they say.
		const said = `${candidate.label} ${candidate.detail ?? ''}`;
		// By word root, so a line can name a skill in another form of the word:
		// "Mentored" names "Mentoring", "tested" names "Testing". The first
		// wording found is the one kept, and the skill's own spelling and its
		// concept's name come first, so the graph's word is shown only when the
		// line has no plainer one.
		const coveredAs: Record<string, string> = {};
		for (const [req, wordings] of answers) {
			const word = [...wordings].find((w) => carriesNameLoosely(w, said));
			if (word) coveredAs[req] = word;
		}
		const named = Object.keys(coveredAs);
		if (named.length > 0) {
			candidate.covers = named;
			candidate.coveredAs = coveredAs;
		}
	}
	return assumed;
}
