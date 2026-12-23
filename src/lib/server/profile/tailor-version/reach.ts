/**
 * What a version leaves out that the job asks for.
 */
import { and, eq } from 'drizzle-orm';
import { dbDirect as db } from '#lib/server/db/index.ts';
import { applications } from '#lib/server/db/schema.ts';
import { getProfileByIdentifier } from '#lib/server/profile/default.ts';
import {
	beyondReach,
	canSurface,
	DROPPABLE_ENTITIES,
	surfaceBar,
	surfaceScore
} from '#lib/tailoring.ts';
import { hiddenSkillsKey } from '#lib/version-coverage.ts';
import { DOCUMENT_TEMPLATE_TAGS } from '#lib/profile-visibility.ts';
import { asStringArray, text } from './shared';
import { scoreCandidates, buildCandidates } from './candidates';

/** Something a chosen document leaves out that speaks to this job. */
export interface ExcludedItem {
	entityType: string;
	entityId: number;
	label: string;
	score: number;
}

/** At most this many per document — a list of everything is not a warning. */
const MAX_EXCLUSIONS_REPORTED = 4;

/**
 * A container this document does not print, holding work that speaks to this
 * job — and that no amount of tailoring will reach, because turning it on is
 * not a decision a run gets to make.
 */
export interface HeldBackParent {
	entityType: string;
	entityId: number;
	label: string;
	/** Relevant items it holds that this document cannot print. */
	count: number;
	/** `template` — "CV only" here. `profile` — off every document. */
	reason: 'template' | 'profile';
}

/**
 * What one scoring pass can say about every candidate document: the relevant
 * things it leaves out, what is out of reach entirely, and which containers are
 * holding that.
 *
 * Three answers rather than one because they are read by three parts of the
 * page — the warning about the document being sent, the ranking of the versions
 * offered as a base, and the strip that names the roles worth turning on — and
 * because all three fall out of the same scoring pass.
 */
export interface VersionReach {
	exclusions: Record<string, ExcludedItem[]>;
	outOfReach: Record<string, number>;
	heldBackParents: Record<string, HeldBackParent[]>;
}

const EMPTY_REACH: VersionReach = { exclusions: {}, outOfReach: {}, heldBackParents: {} };

/**
 * Per candidate document, the relevant things it does NOT show.
 *
 * The hidden-skills strip answers this for skills, by exact name and for free.
 * This is the same question about EVIDENCE — bullets and side projects — which
 * is the more damaging omission: a missing skill name costs you a keyword, a
 * missing bullet costs you the proof. Pick your frontend version for a data
 * role and the pipeline bullet silently stays home.
 *
 * It costs no LLM call and no credits. Item vectors are already cached per
 * content hash in `content_embeddings`, so scoring is cosine over cached
 * vectors; the job's own vector is cached too (see the `queryUnit` argument),
 * so a page view after the first embeds nothing at all. With embeddings
 * unconfigured it degrades to lexical overlap, which is much weaker here — a
 * bullet about migrating a monolith does not lexically resemble "platform
 * engineering" — so the floor does more work than the ranking.
 *
 * Scores are version-independent, so they are computed ONCE and the loop below
 * only re-asks which items each document happens to show.
 */
export async function relevantExclusionsByVersion(opts: {
	profileId: number;
	applicationId: number;
	versionSlugs: string[];
}): Promise<VersionReach> {
	const { profileId, applicationId, versionSlugs } = opts;

	const application = await db.query.applications.findFirst({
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
	});
	const job = application?.job;
	if (!job) return EMPTY_REACH;

	const profile = await getProfileByIdentifier(profileId);
	if (!profile) return EMPTY_REACH;

	const requiredSkills = asStringArray(job.skills_required);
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
	if (!query.text && query.skills.length === 0) return EMPTY_REACH;

	// One scoring pass: an item's relevance to the job does not depend on which
	// document is being considered.
	const { candidates, floor } = await scoreCandidates(
		profileId,
		buildCandidates(profile, 'resume', '', requiredSkills),
		query,
		{ unitType: 'job_query', unitId: job.id }
	);
	const scoreOf = new Map(candidates.map((c) => [`${c.entityType}:${c.entityId}`, c.score]));

	// Decisions recorded ON a version are not accidents: the tailored version
	// hides things because this feature, and the model, said so — with a reason
	// the applicant can read in the diff. Warning about those would have the
	// page argue with itself. Only what the TAGS hold back is news here.
	const decidedAgainst = new Map<string, Set<string>>();
	for (const version of profile.profile_versions ?? []) {
		const slug = (version as { slug?: string | null }).slug;
		const overrides = (version as { overrides?: unknown }).overrides;
		if (!slug || !Array.isArray(overrides)) continue;
		decidedAgainst.set(
			slug,
			new Set(
				overrides
					.filter((o) => (o as { action?: string }).action === 'exclude')
					.map((o) => {
						const row = o as { entity_type: string; entity_id: number };
						return `${row.entity_type}:${row.entity_id}`;
					})
			)
		);
	}

	const result: Record<string, ExcludedItem[]> = {};
	const outOfReach: Record<string, number> = {};
	const heldBackParents: Record<string, HeldBackParent[]> = {};
	const roleLabels = new Map(
		(profile.work_experiences ?? []).map((role) => [
			role.id,
			[text(role.position), text(role.name)].filter(Boolean).join(' at ') || `role ${role.id}`
		])
	);
	// Documents only: tailoring is about what is sent with an application, and
	// the public site is not tailored per job.
	for (const docType of DOCUMENT_TEMPLATE_TAGS) {
		for (const versionSlug of versionSlugs) {
			const built = buildCandidates(profile, docType, versionSlug, requiredSkills).filter((c) =>
				DROPPABLE_ENTITIES.includes(c.entityType)
			);
			const scored = built.map((c) => ({
				...c,
				score: scoreOf.get(`${c.entityType}:${c.entityId}`) ?? 0
			}));

			// The same bar AND the same eligibility test the generator surfaces on,
			// from the same functions: this warning is what tells the applicant a
			// version is leaving out proof, and the two would be worth nothing if
			// they disagreed about which. They did disagree, on parent visibility —
			// see canSurface.
			const bar = surfaceBar(scored, floor);
			const decided = decidedAgainst.get(versionSlug) ?? new Set<string>();

			const excluded = scored
				.filter((c) => canSurface(c) && !decided.has(`${c.entityType}:${c.entityId}`))
				.filter((c) => surfaceScore(c, floor) >= bar)
				.sort((a, z) => surfaceScore(z, floor) - surfaceScore(a, floor))
				.slice(0, MAX_EXCLUSIONS_REPORTED)
				.map((c) => ({
					entityType: c.entityType,
					entityId: c.entityId,
					label: c.label,
					score: c.score
				}));

			if (excluded.length > 0) result[hiddenSkillsKey(docType, versionSlug)] = excluded;

			// The exact complement of the warning above, and the reason it is worth
			// computing here rather than anywhere else: `canBringBack` is what a run
			// may show, so everything it turns down is what THIS base can never be
			// talked into showing. One scoring pass answers both questions.
			//
			// An alternative write-up is NOT counted. Its bullets are unreachable in
			// the same literal sense, but the job they describe is on the page
			// already under the other write-up, so counting them would mark a base
			// down for a loss the reader cannot see.
			// Same bar as the warning above, and the rule itself lives in
			// $lib/tailoring next to the two it has to stay consistent with.
			const stranded = scored.filter((c) => beyondReach(c, floor, bar));
			if (stranded.length > 0) {
				const key = hiddenSkillsKey(docType, versionSlug);
				outOfReach[key] = stranded.length;
				const byParent = new Map<number, HeldBackParent>();
				for (const item of stranded) {
					if (item.parentId === null || !item.parentType) continue;
					const existing = byParent.get(item.parentId);
					if (existing) {
						existing.count += 1;
						continue;
					}
					byParent.set(item.parentId, {
						entityType: item.parentType,
						entityId: item.parentId,
						label: roleLabels.get(item.parentId) ?? `role ${item.parentId}`,
						count: 1,
						reason: item.parentHeldBack === 'profile' ? 'profile' : 'template'
					});
				}
				heldBackParents[key] = [...byParent.values()].sort((a, z) => z.count - a.count);
			}
		}
	}

	return { exclusions: result, outOfReach, heldBackParents };
}
