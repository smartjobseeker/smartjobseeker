/**
 * Work out stored match scores again with the curve that holds a score back by
 * how little the posting says (job/match-score.ts, 2027-01-02). Scores made
 * before it put a 100% match on three skills level with one on fifteen.
 *
 * No model calls: `score_factors` keeps the answers the model's half came from,
 * and `skill_match_percentage` is the other half. A match without them, scored
 * before 2026-10, keeps its score.
 *
 * A match that drops by 5 points or more also loses its written explanation,
 * which may call it perfect. It is written again the next time the job is opened
 * (ai-chat/match-explanation.ts).
 *
 * A row is touched only when the formula from before the curve gives exactly the
 * score it has, so a match scored since, or from a posting edited since, is left
 * alone, and running this twice changes nothing. Dry run by default.
 *
 *   # from cloud/oss, against whichever DB SJS_DATABASE_URL points at
 *   npx dotenvx run -f ../.env -- npx tsx scripts/backfill-match-evidence.ts
 *   npx dotenvx run -f ../.env -- npx tsx scripts/backfill-match-evidence.ts --apply
 */

import { sql } from 'drizzle-orm';
import { queryRawDirect } from '#lib/server/db/index.ts';
import { capScore, type RequirementMiss } from '#lib/job-requirements.ts';
import { matchModelScore } from '#lib/server/ai-chat/match-decisions.ts';
import { blendMatchScore } from '#lib/server/job/match-score.ts';

const APPLY = process.argv.includes('--apply');
const UPDATE_CHUNK = 500;
/** A drop from which the explanation no longer fits its score. */
const REWRITE_FROM = 5;

type Row = {
	id: number;
	job_id: number;
	title: string | null;
	score: number;
	uncapped: number;
	requirement_misses: RequirementMiss[] | null;
	combined: number;
	skill_pct: number;
	description_length: number;
	skill_count: number;
};

/** blendMatchScore as it was before the curve. */
function scoreBefore(row: Row): number {
	const score = Math.round(matchModelScore(row.combined) * 0.65 + row.skill_pct * 0.35);
	if (row.skill_count === 0 && row.description_length < 600) return Math.min(score, 40);
	if (row.description_length > 50) return score;
	return Math.min(score, row.skill_count <= 5 ? 60 : 75);
}

async function main() {
	const rows = await queryRawDirect<Row>(sql`
		SELECT jm.id, jm.job_id, j.title, jm.score,
			COALESCE(jm.score_uncapped, jm.score) AS uncapped, jm.requirement_misses,
			(jm.score_factors->>'combined')::float AS combined,
			COALESCE(jm.skill_match_percentage, 0) AS skill_pct,
			COALESCE(length(j.job_description), 0) AS description_length,
			CASE WHEN jsonb_typeof(j.skills_required::jsonb) = 'array'
				THEN jsonb_array_length(j.skills_required::jsonb) ELSE 0 END
			+ CASE WHEN jsonb_typeof(j.skills_preferred::jsonb) = 'array'
				THEN jsonb_array_length(j.skills_preferred::jsonb) ELSE 0 END AS skill_count
		FROM job_matches jm
		JOIN jobs j ON j.id = jm.job_id
		WHERE jm.skip_reason IS NULL AND jm.score_factors->>'combined' IS NOT NULL
	`);

	let unexplained = 0;
	const changes: { row: Row; uncapped: number; score: number }[] = [];
	for (const row of rows) {
		if (scoreBefore(row) !== row.uncapped) {
			unexplained++;
			continue;
		}
		const uncapped = blendMatchScore({
			llmScore: matchModelScore(row.combined),
			skillMatchPercentage: row.skill_pct,
			descriptionLength: row.description_length,
			skillCount: row.skill_count
		});
		if (uncapped === row.uncapped) continue;
		changes.push({ row, uncapped, score: capScore(uncapped, row.requirement_misses) });
	}

	const drops = changes.map((c) => c.row.score - c.score);
	console.log(`${rows.length} matches with the model's answers kept.`);
	console.log(`${unexplained} left alone: their score is not the old formula's.`);
	console.log(
		`${changes.length} change, ${drops.filter((d) => d >= REWRITE_FROM).length} by ${REWRITE_FROM} points or more:`
	);
	for (const { row, score } of [...changes]
		.sort((a, b) => b.row.score - b.score - (a.row.score - a.score))
		.slice(0, 25)) {
		console.log(
			`  ${String(row.score).padStart(3)} -> ${String(score).padStart(3)}  job ${row.job_id}, ` +
				`${row.skill_count} skills, ${row.description_length} chars: ${(row.title ?? '').slice(0, 60)}`
		);
	}

	if (!APPLY) {
		console.log('\nDry run. Re-run with --apply to write.');
		return;
	}

	for (let i = 0; i < changes.length; i += UPDATE_CHUNK) {
		const values = sql.join(
			changes
				.slice(i, i + UPDATE_CHUNK)
				.map(
					(c) =>
						sql`(${c.row.id}::integer, ${c.row.uncapped}::integer, ${c.score}::integer, ${c.uncapped}::integer, ${c.row.score - c.score >= REWRITE_FROM}::boolean)`
				),
			sql`, `
		);
		// `was` again, so a match scored while this ran keeps its new score.
		await queryRawDirect(sql`
			UPDATE job_matches AS jm
			SET score = v.score, score_uncapped = v.uncapped,
				match_summary = CASE WHEN v.rewrite THEN NULL ELSE jm.match_summary END,
				strengths = CASE WHEN v.rewrite THEN NULL ELSE jm.strengths END,
				gaps = CASE WHEN v.rewrite THEN NULL ELSE jm.gaps END
			FROM (VALUES ${values}) AS v(id, was, score, uncapped, rewrite)
			WHERE jm.id = v.id AND COALESCE(jm.score_uncapped, jm.score) = v.was
		`);
	}
	console.log(`\nWrote ${changes.length} scores.`);
}

main()
	.then(() => process.exit(0))
	.catch((err) => {
		console.error(err);
		process.exit(1);
	});
