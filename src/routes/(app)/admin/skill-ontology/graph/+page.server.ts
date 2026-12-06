/**
 * A focused view of one concept's neighbourhood in the skill graph.
 *
 * ## Why not the whole graph here
 *
 * Not because the whole graph is too big — it is not, and this comment used to
 * say otherwise. "244 nodes is a hairball" reasoned from the size of the
 * vocabulary rather than the size of the graph, and the graph turned out to be
 * 116 nodes in 18 sparse islands, which `graph/all` draws in one screen.
 *
 * It is because the questions differ. The ones worth asking here are local —
 * *what does React reach?*, *why did this job match?*, *what feeds into
 * "Backend development"?* — and each is one concept's ancestry plus its
 * children. `graph/all` answers the question no focused view can, which is
 * what is **missing**: 131 concepts with no approved edge at all.
 *
 * The shape allows it. Measured on the live vocabulary, the maximum out-degree
 * is **3** and the maximum in-degree is **5**, over a hierarchy bounded at four
 * hops. A neighbourhood is therefore small enough to lay out exactly rather
 * than approximately, which is why there is no force simulation and no graph
 * library: depth comes out of the recursive query, and depth IS the layout.
 *
 * That determinism is a feature beyond tidiness — the same concept renders
 * identically every time, so a screenshot is reproducible.
 *
 * ## What is drawn
 *
 * Ancestors follow the edges the matcher follows: upward, approved only, so
 * this shows exactly what a profile listing that skill would expand to.
 * Descendants are drawn one level only — they answer "who else lands here" and
 * fan out fastest.
 */
import { sql } from 'drizzle-orm';
import { queryRawDirect } from '#lib/server/db/index.ts';
import { normalizeSkill } from '#lib/skills.ts';
import { fail } from '@sveltejs/kit';
import { GRAPH_RELATIONS, MATCHING_RELATIONS, MAX_DEPTH } from '#lib/server/job/skill-ontology.ts';
import { createRelation, retireRelation } from '#lib/server/job/skill-relation-edit.ts';
import type { Actions, PageServerLoad } from './$types';
import { adminActions, adminLoad } from '#lib/server/auth/guards.ts';

export interface GraphNode {
	id: number;
	slug: string;
	label: string;
	/** 0 is the focused concept; positive is an ancestor, -1 a direct child. */
	depth: number;
}

export interface GraphEdge {
	/** Needed to retire it. The edges drawn here are real rows, not derived paths. */
	id: number;
	from_id: number;
	to_id: number;
	relation: string;
}

function inList(values: readonly string[]) {
	return sql.join(
		values.map((v) => sql`${v}`),
		sql`, `
	);
}

export const load: PageServerLoad = adminLoad(async ({ url }) => {
	const concepts = await queryRawDirect<{ id: number; slug: string; label: string }>(sql`
		SELECT id, slug, label FROM skill_concepts ORDER BY label
	`);

	const wanted = normalizeSkill(url.searchParams.get('concept') ?? '');
	const root = concepts.find((c) => c.slug === wanted) ?? null;
	if (!root) return { concepts, root: null, nodes: [], edges: [] };

	// Upward: the same traversal the matcher runs, so what is drawn is what
	// would actually match. MIN(depth) because a diamond reaches one ancestor by
	// two paths and the shorter is the one worth drawing it at.
	const ancestors = await queryRawDirect<GraphNode>(sql`
		WITH RECURSIVE up AS (
			SELECT id, 0 AS depth FROM skill_concepts WHERE id = ${root.id}
			UNION
			SELECT r.to_id, up.depth + 1
			FROM up
			JOIN skill_relations r ON r.from_id = up.id
			WHERE r.approved_at IS NOT NULL
			  AND r.relation IN (${inList(MATCHING_RELATIONS)})
			  AND up.depth < ${MAX_DEPTH}
		)
		SELECT c.id, c.slug, c.label, MIN(up.depth)::int AS depth
		FROM up JOIN skill_concepts c ON c.id = up.id
		GROUP BY c.id, c.slug, c.label
	`);

	// Downward, one level: "who else arrives here". Fans out fastest, and past
	// one hop it stops being a neighbourhood and starts being the whole graph.
	const children = await queryRawDirect<GraphNode>(sql`
		SELECT c.id, c.slug, c.label, -1 AS depth
		FROM skill_relations r
		JOIN skill_concepts c ON c.id = r.from_id
		WHERE r.to_id = ${root.id} AND r.approved_at IS NOT NULL
	`);

	const nodes = [...ancestors, ...children.filter((c) => !ancestors.some((a) => a.id === c.id))];
	const ids = nodes.map((n) => n.id);

	// Every edge BETWEEN nodes already in the neighbourhood, and note the relation
	// filter: it used to be absent, so this drew `inDomain` and `related` lines
	// between nodes the traversal above had reached without ever walking them.
	// Harmless while the view was read-only and not harmless now — someone would
	// retire a domain edge from a view that never claimed to show domains. Named
	// explicitly so the set is a decision rather than an accident.
	const edges = ids.length
		? await queryRawDirect<GraphEdge>(sql`
				SELECT r.id, r.from_id, r.to_id, r.relation
				FROM skill_relations r
				WHERE r.approved_at IS NOT NULL
				  AND r.relation IN (${inList(GRAPH_RELATIONS)})
				  AND r.from_id IN (${sql.join(
						ids.map((i) => sql`${i}`),
						sql`, `
					)})
				  AND r.to_id IN (${sql.join(
						ids.map((i) => sql`${i}`),
						sql`, `
					)})
			`)
		: [];

	return { concepts, root, nodes, edges };
});

export const actions: Actions = adminActions({
	createRelation: async ({ request }) => {
		const r = await createRelation(await request.formData());
		return r.ok
			? { success: true }
			: fail(r.refusal.status, { error: r.refusal.error, blockingId: r.refusal.blockingId });
	},
	retireRelation: async ({ request }) => {
		const r = await retireRelation(await request.formData());
		return r.ok ? { success: true } : fail(r.refusal.status, { error: r.refusal.error });
	}
});
