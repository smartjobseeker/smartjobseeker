/**
 * What a version puts beyond a tailoring run's reach.
 */
import { and, eq } from 'drizzle-orm';
import { dbDirect as db } from '#lib/server/db/index.ts';
import { applications } from '#lib/server/db/schema.ts';
import { getProfileByIdentifier } from '#lib/server/profile/default.ts';
import { beyondReach, DROPPABLE_ENTITIES, surfaceBar } from '#lib/tailoring.ts';
import { hiddenSkillsKey } from '#lib/version-coverage.ts';
import { DOCUMENT_TEMPLATE_TAGS } from '#lib/profile-visibility.ts';
import { asStringArray, text } from './shared';
import { scoreCandidates, buildCandidates } from './candidates';

/**
 * Per candidate document, how many items that speak to this job it can never
 * be talked into showing: a run may bring back what a version tag hides, but not
 * a role the applicant keeps off this document. Keyed like the coverage map, and
 * absent for a document that strands nothing. The base suggestion ranks on it
 * (recommendBase).
 *
 * It costs no LLM call and no credits. Item vectors are already cached per
 * content hash in `content_embeddings`, so scoring is cosine over cached
 * vectors; the job's own vector is cached too (see the `queryUnit` argument),
 * so a page view after the first embeds nothing at all. With embeddings
 * unconfigured it degrades to lexical overlap, which is much weaker here.
 *
 * Scores are version-independent, so they are computed ONCE and the loop below
 * only re-asks which items each document happens to show.
 */
export async function outOfReachByVersion(opts: {
	profileId: number;
	applicationId: number;
	versionSlugs: string[];
}): Promise<Record<string, number>> {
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
	if (!job) return {};

	const profile = await getProfileByIdentifier(profileId);
	if (!profile) return {};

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
	if (!query.text && query.skills.length === 0) return {};

	// One scoring pass: an item's relevance to the job does not depend on which
	// document is being considered.
	const { candidates, floor } = await scoreCandidates(
		profileId,
		buildCandidates(profile, 'resume', '', requiredSkills),
		query,
		{ unitType: 'job_query', unitId: job.id }
	);
	const scoreOf = new Map(candidates.map((c) => [`${c.entityType}:${c.entityId}`, c.score]));

	const outOfReach: Record<string, number> = {};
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

			// An alternative write-up is NOT counted. Its bullets are unreachable in
			// the same literal sense, but the job they describe is on the page
			// already under the other write-up, so counting them would mark a base
			// down for a loss the reader cannot see.
			const bar = surfaceBar(scored, floor);
			const stranded = scored.filter((c) => beyondReach(c, floor, bar));
			if (stranded.length > 0) {
				outOfReach[hiddenSkillsKey(docType, versionSlug)] = stranded.length;
			}
		}
	}

	return outOfReach;
}
