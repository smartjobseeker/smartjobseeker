/**
 * `job_matches.requirement_misses` and the cap they put on `score`: keeping
 * them current.
 *
 * The misses are judged in code (`judgeRequirements`, lib/job-requirements.ts)
 * from two stored things, the posting's requirements and the profile's
 * qualifications, so either changing means judging again, never scoring again.
 * `score_uncapped` keeps the score before the cap, so a new diploma lifts it
 * and a removed language lowers it with no model call.
 *
 * Called when a match is written (the matcher), when a profile's education or
 * languages change (profile/write.ts), and for everything by the worker every
 * few hours, which also catches the paths that write those sections in bulk
 * (an import, a resume merge) and is the backfill after a deploy. The same
 * shape as pay-fit-store.ts, for the same reasons.
 */

import { sql, type SQL } from 'drizzle-orm';
import { queryRawDirect, sqlJoin } from '#lib/server/db/index.ts';
import {
	capScore,
	judgeRequirements,
	sameMisses,
	type JobRequirement,
	type RequirementMiss
} from '#lib/job-requirements.ts';
import { loadQualifications } from '#lib/server/profile/qualifications.ts';

/** Which matches to judge again. */
export type RequirementFitScope =
	{ profileId: number } | { jobId: number } | { matchIds: number[] } | { all: true };

type MatchRow = {
	id: number;
	profile_id: number;
	score: number;
	score_uncapped: number | null;
	requirement_misses: RequirementMiss[] | null;
	requirements: JobRequirement[] | null;
};

/** Rows per UPDATE. */
const UPDATE_CHUNK = 500;

function scopeClause(scope: RequirementFitScope): SQL {
	if ('profileId' in scope) return sql`jm.profile_id = ${scope.profileId}`;
	if ('jobId' in scope) return sql`jm.job_id = ${scope.jobId}`;
	if ('matchIds' in scope) return sql`jm.id IN (${sqlJoin(scope.matchIds)})`;
	return sql`TRUE`;
}

/**
 * Judge the matches in `scope` again and write the ones whose misses or score
 * changed. Only scored matches whose posting has been read: a skipped match
 * has no score to cap, and an unread posting has nothing to judge.
 */
export async function refreshRequirementFit(
	scope: RequirementFitScope
): Promise<{ checked: number; changed: number }> {
	if ('matchIds' in scope && scope.matchIds.length === 0) return { checked: 0, changed: 0 };

	const rows = await queryRawDirect<MatchRow>(sql`
		SELECT jm.id, jm.profile_id, jm.score, jm.score_uncapped, jm.requirement_misses,
			j.requirements
		FROM job_matches jm
		JOIN jobs j ON j.id = jm.job_id
		WHERE ${scopeClause(scope)}
		AND jm.skip_reason IS NULL
		AND j.requirements_status = 'done'
	`);
	if (rows.length === 0) return { checked: 0, changed: 0 };

	const qualifications = await loadQualifications(rows.map((r) => r.profile_id));

	const changes: {
		id: number;
		misses: RequirementMiss[];
		score: number;
		uncapped: number;
		rewrite: boolean;
	}[] = [];
	for (const row of rows) {
		const q = qualifications.get(row.profile_id);
		if (!q) continue;
		const misses = judgeRequirements(row.requirements, q);
		// A row from before requirements were judged has its uncapped score in
		// `score`.
		const uncapped = row.score_uncapped ?? row.score;
		const score = capScore(uncapped, misses);
		if (
			row.score_uncapped === uncapped &&
			row.score === score &&
			row.requirement_misses !== null &&
			sameMisses(row.requirement_misses, misses)
		) {
			continue;
		}
		// Text written without these misses may call the match perfect. Cleared,
		// it is written again the next time the job is opened
		// (ai-chat/match-explanation.ts), now with them.
		const rewrite = !sameMisses(row.requirement_misses ?? [], misses);
		changes.push({ id: row.id, misses, score, uncapped, rewrite });
	}

	for (let i = 0; i < changes.length; i += UPDATE_CHUNK) {
		const values = sql.join(
			changes
				.slice(i, i + UPDATE_CHUNK)
				.map(
					(c) =>
						sql`(${c.id}::integer, ${JSON.stringify(c.misses)}::jsonb, ${c.score}::integer, ${c.uncapped}::integer, ${c.rewrite}::boolean)`
				),
			sql`, `
		);
		await queryRawDirect(sql`
			UPDATE job_matches AS jm
			SET requirement_misses = v.misses, score = v.score, score_uncapped = v.uncapped,
				match_summary = CASE WHEN v.rewrite THEN NULL ELSE jm.match_summary END,
				strengths = CASE WHEN v.rewrite THEN NULL ELSE jm.strengths END,
				gaps = CASE WHEN v.rewrite THEN NULL ELSE jm.gaps END
			FROM (VALUES ${values}) AS v(id, misses, score, uncapped, rewrite)
			WHERE jm.id = v.id
		`);
	}

	return { checked: rows.length, changed: changes.length };
}

/**
 * `refreshRequirementFit` for a caller that must not fail because of it: a
 * saved education entry, a scored match. The row keeps what it had, and the
 * worker's next full run puts it right.
 */
export async function refreshRequirementFitQuietly(
	scope: RequirementFitScope,
	context: string
): Promise<void> {
	try {
		await refreshRequirementFit(scope);
	} catch (err) {
		console.error(
			`[requirement-fit] refresh after ${context} failed:`,
			err instanceof Error ? err.message : String(err)
		);
	}
}

/**
 * A posting's formal requirements and this profile's misses against them, as
 * a tool answer reads them (mcp read_job). Null when the posting has not been
 * read yet. The misses are the stored ones, which the job page shows too.
 */
export async function requirementsReport(
	jobId: number,
	profileId: number
): Promise<{
	text: string;
	requirements: JobRequirement[];
	misses: RequirementMiss[] | null;
} | null> {
	const [row] = await queryRawDirect<{
		requirements: JobRequirement[] | null;
		requirement_misses: RequirementMiss[] | null;
	}>(sql`
		SELECT j.requirements, jm.requirement_misses
		FROM jobs j
		LEFT JOIN job_matches jm ON jm.job_id = j.id AND jm.profile_id = ${profileId}
		WHERE j.id = ${jobId} AND j.requirements_status = 'done'
	`);
	if (!row) return null;
	const requirements = row.requirements ?? [];
	const misses = row.requirement_misses;
	const lines = ['Formal requirements the posting states:'];
	if (requirements.length === 0) lines.push('- none');
	for (const r of requirements) {
		lines.push(`- ${r.kind}: "${r.text}"${r.required ? '' : ' (a plus)'}`);
	}
	if (misses) {
		lines.push('', 'Which of them the profile does not show:');
		if (misses.length === 0) lines.push('- none: it meets them all');
		for (const m of misses) {
			const what =
				m.severity === 'hard'
					? 'missing, and required: this caps the match score'
					: m.severity === 'soft'
						? 'missing, but a plus or with an equivalent accepted'
						: 'the profile cannot say: the applicant should check it';
			lines.push(`- "${m.text}": ${what}${m.has ? ` (profile shows: ${m.has})` : ''}`);
		}
	}
	return { text: lines.join('\n'), requirements, misses };
}
