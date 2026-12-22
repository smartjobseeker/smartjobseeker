/**
 * The skill vocabulary as cached embeddings, and expansion over it by cosine.
 *
 * Nothing in the running app calls this. It was how matching found related
 * skills until 2026-08-27, when the skill graph (`skill-ontology.ts`) took over;
 * `getExpandedProfileSkills` in `match-utils.ts` has the measurement. What still
 * uses it are scripts run by hand, on the instance where the graph is built:
 *
 *   - `scripts/tune-skill-embeddings.ts --backfill` fills `skill_embeddings`,
 *     which `scripts/propose-skill-relations.ts` reads to propose edges;
 *   - `scripts/propose-corpus-aliases.ts` embeds what it compares;
 *   - `scripts/eval-skill-matching.ts` scores expansion as a baseline beside
 *     the graph.
 *
 * So an instance that only runs the app needs no rows in that table.
 *
 * The vocabulary is bounded, so all vectors are held in memory and compared in
 * JS. Each distinct skill is embedded once and persisted. Without a configured
 * provider everything here is a no-op.
 */

import { eq } from 'drizzle-orm';
import { dbDirect as db } from '#lib/server/db/index.ts';
import { skill_embeddings } from '#lib/server/db/schema.ts';
import { config } from '#lib/server/config.ts';
import {
	cosineSimilarity,
	embedBatch,
	isEmbeddingConfigured,
	truncateVector
} from '#lib/server/llm/embeddings.ts';
import { normalizeSkill } from '#lib/skills.ts';

interface VocabEntry {
	label: string;
	vector: number[];
}

// In-memory vocabulary for the current embedding model. Loaded lazily on first
// use and grown in place as new skills are embedded. Each process holds its own
// copy; vocab added by another one is picked up on the next start.
let vocab: Map<string, VocabEntry> | null = null;

async function ensureVocabLoaded(): Promise<Map<string, VocabEntry>> {
	if (vocab) return vocab;
	const rows = await db
		.select()
		.from(skill_embeddings)
		.where(eq(skill_embeddings.model, config.embeddingModel));
	// Vectors are stored at native dim; truncate to the working dim once, here,
	// so the cache and every downstream cosine run at the smaller size.
	const dims = config.embeddingWorkingDimensions;
	vocab = new Map(
		rows.map((r) => [
			r.skill,
			{
				label: r.label,
				vector: truncateVector(r.embedding as number[], dims)
			}
		])
	);
	return vocab;
}

/**
 * Embed + persist any of the given skills not already in the vocabulary, and
 * return a Map of normalized-key -> vector for all requested skills.
 * Uses the first-seen original spelling as the stored `label`.
 */
async function getOrCreateVectors(skills: string[]): Promise<Map<string, number[]>> {
	const cache = await ensureVocabLoaded();
	const result = new Map<string, number[]>();

	// Dedupe by normalized key, remembering a representative label.
	const missing = new Map<string, string>(); // key -> label
	for (const raw of skills) {
		const key = normalizeSkill(raw);
		if (!key) continue;
		const hit = cache.get(key);
		if (hit) {
			result.set(key, hit.vector);
		} else if (!missing.has(key)) {
			missing.set(key, raw.trim());
		}
	}

	if (missing.size === 0) return result;

	const keys = [...missing.keys()];
	const labels = keys.map((k) => missing.get(k)!);
	const vectors = await embedBatch(labels);

	// A provider failure (rate limit, decommissioned model, bad key) does NOT
	// always throw: embedDocuments() can resolve with empty vectors where
	// embedQuery() would reject. Persisting those is unrecoverable — the
	// onConflictDoNothing below means a poisoned row is never re-embedded, and
	// cosineSimilarity() returns 0 for a zero-length vector, so the skill
	// silently stops matching forever. Only persist vectors we can verify.
	const valid: number[] = [];
	const invalid: string[] = [];
	for (let i = 0; i < keys.length; i++) {
		if (vectors[i]?.length > 0) valid.push(i);
		else invalid.push(labels[i]);
	}

	if (valid.length > 0) {
		const now = new Date();
		const rows = valid.map((i) => ({
			skill: keys[i],
			label: labels[i],
			embedding: vectors[i],
			model: config.embeddingModel,
			created_at: now
		}));
		// Persist the NATIVE vectors; ignore conflicts (another process may have
		// inserted the same key).
		await db.insert(skill_embeddings).values(rows).onConflictDoNothing();

		// Cache + return at the WORKING dim so freshly-embedded skills compare on
		// the same footing as vocab loaded via ensureVocabLoaded().
		const dims = config.embeddingWorkingDimensions;
		for (const i of valid) {
			const working = truncateVector(vectors[i], dims);
			cache.set(keys[i], { label: labels[i], vector: working });
			result.set(keys[i], working);
		}
	}

	if (invalid.length > 0) {
		// Surface loudly. expandProfileSkills catches this and falls back to exact
		// skills; the backfill must not report success on a bad batch.
		throw new Error(
			`Embedding provider returned ${invalid.length}/${keys.length} empty vectors ` +
				`(model=${config.embeddingModel}). Not persisted. ` +
				`First few: ${invalid.slice(0, 3).join(', ')}`
		);
	}

	return result;
}

/**
 * Expand a profile's skills with semantically-near vocabulary terms.
 *
 * Returns the original skills plus any vocabulary skill whose embedding is
 * within config.embeddingSkillThreshold cosine of a profile skill. No-op
 * (returns input) when embeddings are unconfigured.
 *
 * Never throws: any failure logs and returns the original skills.
 */
export async function expandProfileSkills(profileSkills: string[]): Promise<string[]> {
	if (!isEmbeddingConfigured() || profileSkills.length === 0) {
		return profileSkills;
	}

	try {
		const cache = await ensureVocabLoaded();
		const profileVectors = await getOrCreateVectors(profileSkills);
		const threshold = config.embeddingSkillThreshold;

		const expanded = new Set(profileSkills);
		for (const pvec of profileVectors.values()) {
			for (const entry of cache.values()) {
				if (cosineSimilarity(pvec, entry.vector) >= threshold) {
					expanded.add(entry.label);
				}
			}
		}
		return [...expanded];
	} catch (err) {
		console.warn('[skill-embeddings] expansion failed, falling back to exact skills:', err);
		return profileSkills;
	}
}

/**
 * Embed + persist a batch of skills into the vocabulary without expanding.
 * Used by the scripts named at the top of this file.
 * No-op when embeddings are unconfigured. Returns the number newly embedded.
 */
export async function backfillSkillVocabulary(skills: string[]): Promise<number> {
	if (!isEmbeddingConfigured() || skills.length === 0) return 0;
	const cache = await ensureVocabLoaded();
	const before = cache.size;
	await getOrCreateVectors(skills);
	return cache.size - before;
}

/** Test/maintenance hook: drop the in-memory vocabulary. */
export function _resetVocabCache(): void {
	vocab = null;
}
