/**
 * The whole approved graph, and — the reason to build it — everything not in it.
 *
 * ## What this answers that the focused view cannot
 *
 * The focused view answers "what does React reach?", and you have to already
 * suspect React to ask. This one answers "where is the ontology thin?", which
 * nobody can ask one concept at a time.
 *
 * On dev, 2026-08-26: **134 of 238 concepts have no approved relation at all.**
 * They are in the vocabulary and they match nothing but their own name. The
 * remaining 104 are joined by 103 edges into **16 disconnected islands**. There
 * is no single hierarchy here, and no page said so before this one.
 *
 * The counts move — curation runs against this table daily — so the page reads
 * them live and never repeats them from a comment. The shape is the durable
 * part: more than half the vocabulary reaches nothing, and what remains is many
 * small components rather than one. That sparsity is also what makes it
 * drawable at all; see `island-layout.ts`.
 *
 * ## Approved only, like everywhere else
 *
 * A picture of proposals would be a picture of something that does not affect
 * anyone's matches. What is drawn is what the matcher walks.
 */
import { fail } from '@sveltejs/kit';
import { sql } from 'drizzle-orm';
import { queryRawDirect } from '#lib/server/db/index.ts';
import { GRAPH_RELATIONS } from '#lib/server/job/skill-ontology.ts';
import { createRelation, retireRelation } from '#lib/server/job/skill-relation-edit.ts';
import type { Actions, PageServerLoad } from './$types';
import { adminActions, adminLoad } from '#lib/server/auth/guards.ts';

export interface FullNode {
	id: number;
	slug: string;
	label: string;
}

export interface FullEdge {
	/** Needed to retire one: edges are addressed by row, not by pair. */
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

export const load: PageServerLoad = adminLoad(async () => {
	const relations = sql`
		SELECT id, from_id, to_id, relation FROM skill_relations
		WHERE approved_at IS NOT NULL AND relation IN (${inList(GRAPH_RELATIONS)})
	`;

	const [edges, nodes, isolated] = await Promise.all([
		queryRawDirect<FullEdge>(relations),
		queryRawDirect<FullNode>(sql`
			SELECT c.id, c.slug, c.label
			FROM skill_concepts c
			WHERE c.id IN (SELECT from_id FROM (${relations}) e UNION SELECT to_id FROM (${relations}) e2)
			ORDER BY c.label
		`),
		// Not an error state and not padding: this is the finding. A concept with
		// no approved edge is reachable only by its own name, so it behaves
		// exactly as it did before the ontology existed.
		queryRawDirect<FullNode>(sql`
			SELECT c.id, c.slug, c.label
			FROM skill_concepts c
			WHERE c.id NOT IN (SELECT from_id FROM (${relations}) e UNION SELECT to_id FROM (${relations}) e2)
			ORDER BY c.label
		`)
	]);

	return { nodes, edges, isolated };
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
