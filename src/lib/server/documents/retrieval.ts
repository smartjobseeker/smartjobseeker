/**
 * Project ↔ job relevance retrieval.
 *
 * Ranks the applicant's ACTUAL projects — their work-experience projects and
 * side (personal) projects — against a job, so a cover letter / application
 * answer cites only the ones that fit. Each project is scored on BOTH what the
 * user typed (name, description, technologies, achievements) AND what
 * any attached source/docs revealed (the uploaded documents' summary +
 * keywords). This unifies the two signals instead of ranking uploaded files as
 * a separate list.
 *
 * Two rankers, one interface:
 *  - SEMANTIC (embedding cosine) when SJS_EMBEDDING_ENABLED is on — genuine RAG,
 *    catches paraphrase/synonym fit. See project-embeddings.ts.
 *  - DETERMINISTIC (keyword/skill overlap), which always works, so retrieval
 *    survives embeddings being unconfigured or the provider failing.
 * Both produce the same RankableProject shape, cited by name.
 *
 * Ahead of the deterministic ranker, each project's own skills are widened
 * upward through the skill graph (widenProjectKeywords) — the retrieval half of
 * GraphRAG. A Svelte project reaches "frontend", so a job written in general
 * terms finds it, and the ranker itself knows no graph exists.
 * See planning/SEMANTIC-MATCHING-AND-RAG.md.
 *
 * The two are a UNION rather than a fallback, and that distinction is the whole
 * value of the graph here. As a fallback the widened ranker ran only when
 * embeddings were off or the floor cleared nobody — so with embeddings on, which
 * is the normal case, the graph affected no request at all. `withGraphPick` then
 * gave it the last of the K slots on every request, bounded to exactly one so
 * the change was measurable and reversible.
 *
 * Since 2026-09-25 the default is reciprocal rank fusion of the two full lists
 * instead (mergeProjectRankings), after a hand-labelled set put it ahead of the
 * slot; SJS_PROJECT_RETRIEVAL_MERGE=graph_slot brings the slot back. See
 * planning/PROJECT-RETRIEVAL-FUSION.md.
 */

import { dbDirect as db } from '#lib/server/db/index.ts';
import { eq } from 'drizzle-orm';
import { side_projects, work_experiences } from '#lib/server/db/schema.ts';
import { config } from '#lib/server/config.ts';
import { type EmbeddableUnit, projectKey, semanticScoreProjects } from './project-embeddings';
import { expandForRetrieval } from '#lib/server/job/skill-ontology.ts';
import { normalizeSkill } from '#lib/skills.ts';
import { profile_document_projects } from '#lib/server/db/schema.ts';
import {
	type FusionOptions,
	reciprocalRankFusion,
	RRF_DEFAULT_K
} from '#lib/server/search/rank-fusion.ts';
import type { RankerKind, RetrievalItem, RetrievalVia, RetrievedBlock } from './retrieval-record';

export interface JobLike {
	title?: string | null;
	job_description?: string | null;
	skills_required?: string[] | null;
}

/** A project (typed + doc-enriched) that can be ranked against a job. */
export interface RankableProject {
	/** Set when the caller named this project rather than the ranker finding it. */
	pinned?: boolean;
	/**
	 * Set when the graph-widened ranker put this here and semantic ranking had
	 * not. Deliberately NOT shown to the model — it is for measuring whether the
	 * union earns its query, which is otherwise unanswerable from the outside.
	 */
	viaGraph?: boolean;
	/**
	 * How this pick was made, stamped on the way out of rankedProfileProjects for
	 * the retrieval record. Like `viaGraph` it is NOT shown to the model: it
	 * describes the retrieval, not the applicant.
	 */
	via?: RetrievalVia;
	/**
	 * Fused picks only: the project's rank in the semantic and in the
	 * graph-widened keyword list, each absent when that list did not hold it.
	 * For the retrieval record; not shown to the model.
	 */
	semanticRank?: number;
	keywordRank?: number;
	kind: 'side_project' | 'work_experience_project';
	id: number;
	/**
	 * The work experience a work_experience_project hangs off, so the retrieval
	 * record can link to it — `/profile/work-experience/[id]/projects/[pid]`
	 * needs both halves and the project id alone does not carry the first.
	 * Unset for side projects, which are addressed by their own id.
	 */
	parentId?: number;
	title: string;
	/** e.g. "at Acme Corp" for a work-experience project; "" for a side project. */
	context: string;
	/** Technologies (typed) ∪ attached-document keywords — for skill matching. */
	keywords: string[];
	/** Description / outcome / achievements prose — for text matching. */
	text: string;
	/** The rich blurb handed to the writer to cite (typed data + doc summaries). */
	citation: string;
	/**
	 * ONLY the attachment-derived evidence (uploaded doc / repo summaries +
	 * keywords), for match scoring — the part the profile blob doesn't already
	 * carry. "" when the project has no attachments.
	 */
	docEvidence?: string;
}

/** Normalize for loose token matching; keep tech chars like + # . */
function norm(s: string): string {
	return s
		.toLowerCase()
		.replace(/[^a-z0-9+#. ]/g, ' ')
		.replace(/\s+/g, ' ')
		.trim();
}

/**
 * Overlap score of one project against a job. An explicit required-skill match
 * (via a technology or doc keyword) weighs most; a job skill merely appearing
 * in the project's own prose also counts. Pure — unit-testable.
 */
export function scoreProjectAgainstJob(
	project: { keywords: string[]; text?: string },
	job: JobLike
): number {
	const jobSkills = (job.skills_required ?? []).map(norm).filter(Boolean);
	const jobText = norm(
		[job.title, job.job_description, ...(job.skills_required ?? [])].filter(Boolean).join(' ')
	);

	let score = 0;
	for (const raw of project.keywords ?? []) {
		const kw = norm(raw);
		if (kw.length < 2) continue;
		const skillMatch = jobSkills.some(
			(s) => s === kw || (kw.length >= 3 && s.includes(kw)) || (s.length >= 3 && kw.includes(s))
		);
		if (skillMatch) {
			score += 3;
			continue;
		}
		if (kw.length >= 3 && jobText.includes(kw)) score += 1;
	}
	// A required skill mentioned in the project's own prose also counts.
	if (project.text) {
		const ptext = norm(project.text);
		for (const s of jobSkills) {
			if (s.length >= 3 && ptext.includes(s)) score += 1;
		}
	}
	return score;
}

/** Rank projects by relevance to a job; drop zero-score, take top K. Pure. */
export function rankProjects<T extends { keywords: string[]; text?: string }>(
	projects: T[],
	job: JobLike,
	k = 3
): (T & { score: number })[] {
	return projects
		.map((p) => ({ ...p, score: scoreProjectAgainstJob(p, job) }))
		.filter((p) => p.score > 0)
		.sort((a, b) => b.score - a.score)
		.slice(0, k);
}

const clip = (s: string, n: number): string => (s.length > n ? s.slice(0, n).trimEnd() + '…' : s);

function asStrings(v: unknown): string[] {
	return Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : [];
}

function dedupe(arr: string[]): string[] {
	const seen = new Set<string>();
	const out: string[] = [];
	for (const s of arr) {
		const t = s.trim();
		const key = t.toLowerCase();
		if (t && !seen.has(key)) {
			seen.add(key);
			out.push(t);
		}
	}
	return out;
}

/**
 * What a project's heading says beside its title: where it was done, and the
 * applicant's own part in it when they gave one ("at Acme Corp; role: tech
 * lead"). In the heading rather than the citation so the 800-character clip
 * can never cut it, and so the writer reads the part they played before the
 * prose that describes it. Empty for a side project with no role, as before.
 */
export function projectContext(company: string | null, role: string | null): string {
	return [company ? `at ${company}` : '', role?.trim() ? `role: ${role.trim()}` : '']
		.filter(Boolean)
		.join('; ');
}

function buildCitation(description: string, docSummaries: string[], techs: string[]): string {
	const parts: string[] = [];
	if (description.trim()) parts.push(description.trim());
	if (docSummaries.length) parts.push(docSummaries.join(' '));
	if (techs.length) parts.push(`Technologies: ${techs.join(', ')}.`);
	return clip(parts.join(' ').trim(), 800);
}

/** One attached document/repo, reduced to what retrieval needs. */
export interface DocRow {
	id: number;
	title: string | null;
	original_filename: string | null;
	summary: string | null;
	keywords: unknown;
}

/**
 * Embed text for a project's OWN typed data (no attachment content — each
 * attachment is embedded as its own unit). Clipped generously; providers
 * truncate long inputs anyway.
 */
function buildTypedEmbedText(
	title: string,
	context: string,
	description: string,
	techs: string[]
): string {
	return clip(
		[title, context, description, techs.join(', ')]
			.map((s) => s.trim())
			.filter(Boolean)
			.join('\n'),
		8000
	);
}

/** Embed text for a single attachment (its label + summary + keywords). */
function buildAttachmentEmbedText(projectTitle: string, doc: DocRow): string {
	const label = doc.title?.trim() || doc.original_filename?.trim() || '';
	return clip(
		[projectTitle, label, doc.summary ?? '', asStrings(doc.keywords).join(', ')]
			.map((s) => s.trim())
			.filter(Boolean)
			.join('\n'),
		8000
	);
}

/**
 * The attachment-only evidence for a project (summaries + keywords), for match
 * scoring. Excludes typed project data, which the profile blob already carries.
 * Returns "" when the project has no summarized attachments.
 */
export function buildDocEvidence(docs: DocRow[]): string {
	const lines = docs
		.map((d) => {
			const label = d.title?.trim() || d.original_filename?.trim() || 'Source';
			const summary = (d.summary ?? '').trim();
			const kws = asStrings(d.keywords);
			if (!summary && kws.length === 0) return '';
			const kwPart = kws.length ? ` [${kws.join(', ')}]` : '';
			return `- ${label}: ${summary}${kwPart}`.trim();
		})
		.filter(Boolean);
	return lines.join('\n');
}

/** A project named by the caller rather than found by ranking it. */
export interface PinnedProject {
	kind: RankableProject['kind'];
	id: number;
}

/**
 * Each project's skills, widened with what they imply — the "Graph" half of
 * GraphRAG.
 *
 * A project is tagged with the specific things it used ("Svelte", "PostgreSQL");
 * a posting is written in whatever terms its author chose, often general
 * ("frontend"). Nothing overlaps, and the project is dropped despite being the
 * right one. Walking the project UP to the terms a posting might use closes that
 * gap, and it is the same movement getExpandedProfileSkills makes on the other
 * side of the match — the applicant's specifics reach the employer's generalities.
 *
 * Widening the JOB downward instead would work on the same example and is the
 * wrong shape. Downward fan-out does not converge — measured on the live graph a
 * bidirectional hop reaches 19 concepts at worst and 170 by depth 4, against 10
 * for any upward depth — so it would have to be clamped to a single hop. It also
 * inflates scores, since a project listing four sibling technologies would score
 * four hits on one requirement. Per project, per profile, it is cacheable and
 * the job is not.
 *
 * ⚠️ This lifts the DETERMINISTIC ranker only. The semantic ranker scores against
 * vectors built from each project's typed text, which this does not touch.
 * Putting ancestors in that text would make the graph bite there too, at the risk
 * of pulling every project toward the same generic terms — a change worth
 * measuring before making, not assuming.
 *
 * Never throws: an unreachable graph costs the raw project skills, not the
 * ranking.
 *
 * Exported for its test — the fallback path is the one that must not regress,
 * and it is unreachable through relevantProfileProjects without a database.
 * `expand` is the graph walk; the project-retrieval golden set passes one that
 * answers from its snapshot of the ontology, so it widens offline through this
 * same code.
 */
export async function widenProjectKeywords<T extends { keywords: string[] }>(
	projects: T[],
	expand: typeof expandForRetrieval = expandForRetrieval
): Promise<T[]> {
	const all = [...new Set(projects.flatMap((p) => p.keywords))];
	if (all.length === 0) return projects;
	try {
		const near = await expand(all);
		if (near.size === 0) return projects;
		return projects.map((p) => {
			const implied = p.keywords.flatMap(
				(k) => near.get(normalizeSkill(k))?.map((c) => c.label) ?? []
			);
			return implied.length ? { ...p, keywords: dedupe([...p.keywords, ...implied]) } : p;
		});
	} catch (err) {
		console.warn('[retrieval] graph expansion failed, ranking on raw project skills:', err);
		return projects;
	}
}

/**
 * Load the applicant's projects (work-experience + side) as rankable projects,
 * with attached documents folded in, and the units the semantic ranker embeds:
 * one per project's own typed data and one per attachment.
 *
 * Split from rankedProfileProjects so the project-retrieval golden set can
 * snapshot exactly what the rankers read.
 */
export async function loadRankableProjects(
	profileId: number
): Promise<{ projects: RankableProject[]; units: EmbeddableUnit[] }> {
	const docCols = {
		id: true,
		title: true,
		original_filename: true,
		summary: true,
		keywords: true
	} as const;
	const [sideRows, weRows] = await Promise.all([
		db.query.side_projects.findMany({
			where: eq(side_projects.profile_id, profileId),
			columns: { id: true, name: true, project_role: true, summary: true },
			with: {
				side_project_technologies: { columns: { name: true } },
				side_project_achievements: { columns: { description: true } },
				profile_document_projects: { columns: docCols }
			}
		}),
		db.query.work_experiences.findMany({
			where: eq(work_experiences.profile_id, profileId),
			columns: { id: true, name: true },
			with: {
				work_experience_projects: {
					columns: {
						id: true,
						name: true,
						project_role: true,
						description: true
					},
					with: {
						achievements: {
							columns: { description: true },
							orderBy: (t, { asc }) => asc(t.sort)
						},
						work_experience_project_technologies: { columns: { name: true } },
						profile_document_projects: { columns: docCols }
					}
				}
			}
		})
	]);

	const projects: RankableProject[] = [];
	// One embeddable unit per project (its typed data) + one per attachment.
	const units: EmbeddableUnit[] = [];

	const addProject = (
		kind: RankableProject['kind'],
		id: number,
		title: string,
		context: string,
		description: string,
		techs: string[],
		docs: DocRow[],
		parentId?: number
	) => {
		const docKeywords = docs.flatMap((d) => asStrings(d.keywords));
		const docSummaries = docs.map((d) => d.summary ?? '').filter(Boolean);
		projects.push({
			kind,
			id,
			...(parentId === undefined ? {} : { parentId }),
			title,
			context,
			keywords: dedupe([...techs, ...docKeywords]),
			text: description,
			citation: buildCitation(description, docSummaries, techs),
			docEvidence: buildDocEvidence(docs)
		});
		// Typed unit (attachment_id 0) + one unit per attachment, max-pooled later.
		units.push({
			projectKind: kind,
			projectId: id,
			attachmentId: 0,
			embedText: buildTypedEmbedText(title, context, description, techs)
		});
		for (const d of docs) {
			const embedText = buildAttachmentEmbedText(title, d);
			if (embedText) {
				units.push({
					projectKind: kind,
					projectId: id,
					attachmentId: d.id,
					embedText
				});
			}
		}
	};

	for (const sp of sideRows) {
		if (!sp.name?.trim()) continue;
		const techs = sp.side_project_technologies.map((t) => t.name ?? '').filter(Boolean);
		const achievements = sp.side_project_achievements
			.map((a) => a.description ?? '')
			.filter(Boolean);
		const description = [sp.summary ?? '', ...achievements].filter(Boolean).join(' ');
		addProject(
			'side_project',
			sp.id,
			sp.name.trim(),
			projectContext(null, sp.project_role),
			description,
			techs,
			sp.profile_document_projects
		);
	}

	for (const we of weRows) {
		for (const wep of we.work_experience_projects) {
			if (!wep.name?.trim()) continue;
			const techs = wep.work_experience_project_technologies
				.map((t) => t.name ?? '')
				.filter(Boolean);
			const achievements = wep.achievements.map((a) => a.description ?? '').filter(Boolean);
			const description = [wep.description ?? '', ...achievements].filter(Boolean).join(' ');
			addProject(
				'work_experience_project',
				wep.id,
				wep.name.trim(),
				projectContext(we.name, wep.project_role),
				description,
				techs,
				wep.profile_document_projects,
				we.id
			);
		}
	}

	return { projects, units };
}

/**
 * Load the applicant's projects (work-experience + side), fold in any attached
 * documents, and return the top-K relevant to `job` together with the ranker
 * that chose them.
 *
 * `pinned` names a project the caller already knows this is about — it is
 * always included, always first, and takes one of the K slots.
 *
 * The `ranker` is reported separately from the picks because it survives an
 * EMPTY result, and that is the case worth recording: "embeddings ran and the
 * floor cleared nobody" and "embeddings were off and no keyword hit" are the
 * same empty list and very different bugs. Callers that only want the projects
 * use `relevantProfileProjects`.
 */
export async function rankedProfileProjects(
	profileId: number,
	job: JobLike,
	k = 3,
	pinned?: PinnedProject
): Promise<{ ranked: (RankableProject & { score: number })[]; ranker: RankerKind }> {
	const { projects, units } = await loadRankableProjects(profileId);

	// A pinned project is the subject, not a candidate: the applicant said this
	// piece of writing is about it. It goes first and it is never ranked away —
	// scoring it against a query derived from the thing being written *about* it
	// is circular, and a floor that dropped it would leave the model to write
	// about a project it was never shown.
	const subject = pinned
		? projects.find((p) => p.kind === pinned.kind && p.id === pinned.id)
		: undefined;
	const rest = subject ? projects.filter((p) => p !== subject) : projects;
	const remaining = subject ? Math.max(0, k - 1) : k;

	// Both rankers run in full, and mergeProjectRankings decides what reaches the
	// K slots. The widened keyword list is needed either way — as the graph's slot,
	// as a fusion input, or as the whole answer when semantic is unavailable — so
	// both modes cost the same one graph query.
	let ranked: (RankableProject & { score: number })[];
	let ranker: RankerKind;
	if (remaining === 0 || rest.length === 0) {
		// Nothing was ranked — the pinned subject took the only slot, or the profile
		// has no other projects. Neither is "we ranked and nothing cleared".
		ranked = [];
		ranker = 'none';
	} else {
		const scores = await semanticScoreProjects(profileId, units, job);
		const semantic = scores ? rankBySemanticScores(rest, scores) : [];
		const keyword = rankProjects(await widenProjectKeywords(rest), job, Infinity);
		({ ranked, ranker } = mergeProjectRankings(
			semantic,
			keyword,
			remaining,
			config.projectRetrievalMerge
		));
	}

	// Stamp how each pick was made while the answer is still in scope. The graph's
	// reserved slot is scored deterministically even on a semantic list, so `via`
	// is per item and `ranker` is per source; neither reaches the model. A fused
	// pick already says which list found it.
	const stamped: (RankableProject & { score: number })[] = ranked.map((p) => ({
		...p,
		via: p.via ?? (p.viaGraph ? 'graph' : ranker === 'semantic' ? 'semantic' : 'overlap')
	}));

	// The score on the subject is a sort key, not a measurement: nothing ranked it,
	// and 1 keeps it above the cosine scores it is being listed with.
	return {
		ranked: subject ? [{ ...subject, score: 1, pinned: true, via: 'pinned' }, ...stamped] : stamped,
		ranker
	};
}

/**
 * The top-K projects relevant to `job` — the picks alone, for callers that have
 * no use for how they were chosen (match scoring, the cover-letter subject).
 */
export async function relevantProfileProjects(
	profileId: number,
	job: JobLike,
	k = 3,
	pinned?: PinnedProject
): Promise<(RankableProject & { score: number })[]> {
	return (await rankedProfileProjects(profileId, job, k, pinned)).ranked;
}

/** How project retrieval merges its two rankers; see config.projectRetrievalMerge. */
export type ProjectMergeMode = 'fused' | 'graph_slot';

/**
 * The fusion settings project retrieval uses: k = 60 and equal weights, the
 * usual starting point. The labelled set in cloud/scripts/golden/project-retrieval
 * compared them with k = 10 and a double-weighted semantic list (2026-09-25).
 * k = 10 tied on best found and was ahead on good and wrong picks by a single
 * pick, too little to move off the conventional value; weighting the semantic
 * list double was behind on every measure.
 */
export const PROJECT_FUSION: Readonly<FusionOptions> = { k: RRF_DEFAULT_K };

type Scored = RankableProject & { score: number };

/**
 * Merge the two rankers' lists into the K projects retrieval returns.
 *
 * `semantic` is every project at or above the cosine floor, best first;
 * `keyword` every project the graph-widened keyword ranker scores above zero,
 * best first. Both FULL lists, not top-K: under fusion a project fourth on both
 * lists must be able to beat one first on one list and absent from the other.
 *
 * Fallbacks are the same in both modes. No semantic list — embeddings off, the
 * provider failed, or nothing cleared the floor — means the keyword list alone
 * decides (`overlap`). A floor that rejects every project would leave the
 * writer with none at all, so there the widened keywords are the whole answer
 * rather than a supplement.
 *
 *  - `graph_slot` (the default until 2026-09-25): semantic leads and the keyword
 *    ranker gets the last slot — see pickGraphSlot.
 *  - `fused` (the default): reciprocal rank fusion of both lists, the semantic
 *    list first so it wins a tie (rank-fusion.ts). An empty keyword list leaves
 *    the semantic list to decide alone, reported as `semantic`, since nothing
 *    was fused. Each fused pick carries its ranks and a `via` naming the lists
 *    that held it, and its `score` is the fused score.
 *
 * Pure, and exported so the project-retrieval golden set can replay both modes
 * from a snapshot through the same code production runs.
 */
export function mergeProjectRankings(
	semantic: Scored[],
	keyword: Scored[],
	k: number,
	mode: ProjectMergeMode,
	fusion: Readonly<FusionOptions> = PROJECT_FUSION
): { ranked: Scored[]; ranker: RankerKind } {
	if (semantic.length === 0) return { ranked: keyword.slice(0, k), ranker: 'overlap' };
	if (mode === 'graph_slot') {
		return {
			ranked: pickGraphSlot(semantic.slice(0, k), keyword.slice(0, k), k),
			ranker: 'semantic'
		};
	}
	if (keyword.length === 0) return { ranked: semantic.slice(0, k), ranker: 'semantic' };

	const byKey = new Map<string, Scored>();
	for (const p of [...keyword, ...semantic]) byKey.set(projectKey(p.kind, p.id), p);
	const entries = (list: Scored[]) =>
		list.map((p) => ({ id: projectKey(p.kind, p.id), score: p.score }));
	const fused = reciprocalRankFusion(
		[
			{ name: 'semantic', entries: entries(semantic) },
			{ name: 'keyword', entries: entries(keyword) }
		],
		fusion
	);
	const ranked = fused.slice(0, k).map((f): Scored => {
		const { semantic: semanticRank, keyword: keywordRank } = f.ranks;
		return {
			...byKey.get(f.id)!,
			score: f.score,
			via: semanticRank && keywordRank ? 'both' : semanticRank ? 'semantic' : 'keyword',
			...(semanticRank === undefined ? {} : { semanticRank }),
			...(keywordRank === undefined ? {} : { keywordRank })
		};
	});
	return { ranked, ranker: 'fused' };
}

/**
 * Let the graph-widened ranker claim the last slot, when it has something
 * semantic ranking missed.
 *
 * Only with SJS_PROJECT_RETRIEVAL_MERGE=graph_slot since 2026-09-25: the
 * default is fusion (mergeProjectRankings), which merges the same two lists by
 * rank without a fixed slot. What follows is why the slot came first.
 *
 * ## Why a slot and not a merge
 *
 * The two scores are not comparable and cannot be made so: cosine is bounded in
 * [0, 1] with a configured floor, while the deterministic score is an unbounded
 * count of keyword hits (+3 a required skill, +1 a mention). Any arithmetic that
 * puts them on one scale is a fabricated weighting. Ranks are comparable;
 * numbers are not, so this merges by rank and takes exactly one.
 *
 * ## Why exactly one
 *
 * Because the change has to be bounded to be reversible. Interleaving the two
 * lists would hand the graph a third of a K=3 prompt on its first day of
 * affecting anything. This trades the *last* semantic pick for the graph's
 * first, so the worst case is one slot, and the projects the semantic ranker was
 * most confident about are never displaced.
 *
 * The cost is one `expandForRetrieval` query per request — the widening no
 * longer happens lazily, which is the entire point of the change.
 *
 * `viaGraph` marks what it added. Without it there is no way to answer "does
 * this help?", and picking the size of the change before measuring the first one
 * is how the fallback ended up dark for a week.
 *
 * Exported for its test, for the same reason `widenProjectKeywords` is: reaching
 * it through `relevantProfileProjects` needs a database and an embedding
 * provider, and the displacement rule is the part that must not regress.
 * rankedProfileProjects widens once and calls pickGraphSlot, the pure half.
 */
export async function withGraphPick(
	semantic: (RankableProject & { score: number })[],
	candidates: RankableProject[],
	job: JobLike,
	k: number
): Promise<(RankableProject & { score: number })[]> {
	return pickGraphSlot(semantic, rankProjects(await widenProjectKeywords(candidates), job, k), k);
}

/**
 * The displacement rule of withGraphPick, on lists already ranked: `semantic`
 * the top K by cosine, `keyword` the top K of the graph-widened keyword ranker.
 * Only the keyword list's top K is looked at, as it always was — a newcomer from
 * further down would be a different rule, not the same one on more data.
 */
export function pickGraphSlot(
	semantic: (RankableProject & { score: number })[],
	keyword: (RankableProject & { score: number })[],
	k: number
): (RankableProject & { score: number })[] {
	const chosen = new Set(semantic.map((p) => projectKey(p.kind, p.id)));
	const newcomer = keyword.slice(0, k).find((p) => !chosen.has(projectKey(p.kind, p.id)));
	if (!newcomer) return semantic;

	// `rankProjects` already dropped everything scoring zero, so a newcomer has at
	// least one real keyword hit against this job rather than merely being next in
	// an arbitrary order.
	const kept = semantic.length < k ? semantic : semantic.slice(0, k - 1);
	console.log(
		`[retrieval] graph pick: ${newcomer.kind}#${newcomer.id} "${newcomer.title}" ` +
			`(deterministic ${newcomer.score}), ${semantic.length === kept.length ? 'spare slot' : 'displacing the last semantic pick'}`
	);
	// A sort key, not a measurement — the same convention the pinned subject uses.
	// It sits at the floor of the list it joins because it is appended last and
	// nothing downstream re-sorts.
	const floor = semantic[semantic.length - 1].score;
	return [...kept, { ...newcomer, score: floor, viaGraph: true }];
}

/**
 * Rank projects by their semantic cosine scores, dropping anything below the
 * relevance floor (config by default) and taking the top K — all of them unless
 * K is given, since the merge wants the full list. Same output shape as the
 * deterministic rankProjects, so downstream formatting is identical.
 *
 * Exported so the project-retrieval golden set ranks its snapshot the way
 * production does.
 */
export function rankBySemanticScores(
	projects: RankableProject[],
	scores: Map<string, number>,
	k = Infinity,
	floor = config.embeddingProjectThreshold
): (RankableProject & { score: number })[] {
	return projects
		.map((p) => ({ ...p, score: scores.get(projectKey(p.kind, p.id)) ?? 0 }))
		.filter((p) => p.score >= floor)
		.sort((a, b) => b.score - a.score)
		.slice(0, k);
}

/**
 * Format ranked projects into a self-contained prompt block (its own header, so
 * callers just interpolate it). Returns "" when there are no matches.
 */
export function formatProjectCitations(ranked: RankableProject[]): string {
	if (ranked.length === 0) return '';
	const subject = ranked.find((p) => p.pinned);
	const items = ranked.map((p, i) => {
		const head = p.context ? `${p.title} (${p.context})` : p.title;
		const mark = p.pinned ? ' — THE SUBJECT' : '';
		return `${i + 1}. ${head}${mark}\n${p.citation}`;
	});
	const subjectNote = subject
		? `\n\nThe project marked THE SUBJECT is the one this piece of writing is about — ` +
			`the applicant said so, it was not inferred. Write about that one. The others are ` +
			`background, to be drawn on only where they genuinely bear on it.`
		: '';
	return (
		'## Relevant projects from the applicant\n\n' +
		"These are the applicant's REAL projects — from their work experience, " +
		'personal projects, and any source/docs they uploaded. Cite the ones that ' +
		'fit this role; ground every claim only in the notes here, do not invent.' +
		subjectNote +
		'\n\n' +
		items.join('\n\n')
	);
}

/**
 * The applicant's own page for a ranked project, so the retrieval record can
 * link to what it cited. Undefined when there is nowhere to send them — a
 * work-experience project loaded before `parentId` existed has no addressable
 * page, and a dead link is worse than a plain name.
 */
export function projectHref(p: RankableProject): string | undefined {
	if (p.kind === 'side_project') return `/profile/side-projects/${p.id}`;
	if (p.parentId === undefined) return undefined;
	return `/profile/work-experience/${p.parentId}/projects/${p.id}`;
}

/**
 * One-call convenience for prompt call sites: load + rank + format the top-K
 * projects relevant to a job, returning the ready-to-interpolate block ("" if
 * none) and the record of what it cites. `job.skills_required` may be passed
 * straight from the (untyped json) jobs column — cast it to string[] | null at
 * the call site.
 */
export async function relevantProjectsBlock(
	profileId: number,
	job: JobLike,
	k = 3,
	pinned?: PinnedProject
): Promise<RetrievedBlock> {
	const { ranked, ranker } = await rankedProfileProjects(profileId, job, k, pinned);
	return {
		text: formatProjectCitations(ranked),
		ranker,
		items: ranked.map((p): RetrievalItem => ({
			source: 'projects',
			kind: p.kind,
			id: p.id,
			...(p.parentId === undefined ? {} : { parentId: p.parentId }),
			title: p.title,
			...(p.context ? { context: p.context } : {}),
			score: p.score,
			via: p.via ?? (ranker === 'semantic' ? 'semantic' : 'overlap'),
			...(p.semanticRank === undefined ? {} : { semanticRank: p.semanticRank }),
			...(p.keywordRank === undefined ? {} : { keywordRank: p.keywordRank })
		}))
	};
}

/**
 * Format the attachment-derived evidence of the top-ranked projects into a
 * neutral, self-contained block for MATCH SCORING. Unlike the citation block,
 * this emits ONLY the uploaded doc/repo evidence (not typed project data the
 * profile blob already carries) and frames it for honest weighing, not
 * advocacy. Returns "" when no ranked project has attachment evidence.
 */
export function formatSupportingEvidence(ranked: RankableProject[]): string {
	const items = ranked
		.filter((p) => (p.docEvidence ?? '').trim())
		.map((p) => {
			const head = p.context ? `${p.title} (${p.context})` : p.title;
			return `### ${head}\n${p.docEvidence!.trim()}`;
		});
	if (items.length === 0) return '';
	return (
		"## Supporting evidence from the applicant's attached materials\n\n" +
		'The applicant attached source code, documents, and/or repositories to ' +
		'some projects; below is what those materials revealed, for the projects ' +
		'most relevant to THIS job. Treat it as factual evidence to weigh for BOTH ' +
		'fit and gaps — it supplements the profile above and is not grounds to ' +
		'inflate the score. Base any claim only on what is stated here.\n\n' +
		items.join('\n\n')
	);
}

/**
 * One-call convenience for the match-scoring prompt: the attachment-derived
 * evidence for the top-K job-relevant projects, ready to interpolate ("" if the
 * profile has no attachments or none are relevant).
 *
 * COST GATE: returns "" without ranking or embedding when the profile has no
 * attachments at all — the common case — so scoring pays nothing extra unless
 * there is genuinely new evidence to surface.
 */
export async function relevantSupportingEvidence(
	profileId: number,
	job: JobLike,
	k = 3
): Promise<string> {
	const hasDocs = await db.query.profile_document_projects.findFirst({
		where: eq(profile_document_projects.profile_id, profileId),
		columns: { id: true }
	});
	if (!hasDocs) return '';
	const ranked = await relevantProfileProjects(profileId, job, k);
	return formatSupportingEvidence(ranked);
}
