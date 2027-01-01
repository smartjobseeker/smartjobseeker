/**
 * `job_matches.avoid_work`: which of the kinds of work someone doesn't want
 * each of their jobs is. Asked once per job and kind, and read by the
 * preference fit (preference-fit-store.ts), which the caller refreshes after.
 *
 * Two callers. A job that was just scored is asked about at once
 * (matcher/store.ts), so it takes its right place in the list from the start.
 * The jobs already there when a kind is added follow in the worker
 * (worker/avoid-work.ts), which also picks up whatever failed here.
 *
 * The house pays: a posting is a hundredth of a cent, so it is counted against
 * the daily limit (llm/spend-limit.ts) and not against anyone's plan. An account
 * gets so many a day (avoid-work-allowance.ts). It writes
 * no `ai_chats` row either. The answers on the match are the record, and a row
 * per job would store every posting once more for each change of the list.
 */
import { sql, type SQL } from 'drizzle-orm';
import type { AvoidWorkAnswers } from '#lib/avoid-work.ts';
import { config } from '#lib/server/config.ts';
import { mayCauseSpend } from '#lib/server/account/spend-eligibility.ts';
import { queryRawDirect, sqlJoin } from '#lib/server/db/index.ts';
import { DailySpendLimitReached } from '#lib/server/llm/spend-limit.ts';
import { usedUpToday, countTokens } from './avoid-work-allowance.ts';
import { systemOne } from '#lib/server/llm/typesafe.ts';
import {
	AVOID_WORK_FINGERPRINT,
	avoidWorkProbabilities,
	avoidWorkRequest,
	type AvoidWorkPosting
} from '#lib/server/ai-chat/avoid-work-decisions.ts';

/** Whether this server can answer the question. Without it the setting is not offered. */
export function canJudgeWork(): boolean {
	return !!config.typesafeApiKey;
}

/** Which matches to ask about: named ones, or any that still have a question open. */
export type AvoidWorkScope = { matchIds: number[] } | { limit: number; except?: number[] };

type PendingRow = AvoidWorkPosting & {
	id: number;
	account: string;
	kinds: string[];
	held: AvoidWorkAnswers | null;
};

/** Calls at once. Jev answers in about a third of a second. */
const CONCURRENCY = 4;

/** This many failures in a row means the provider is down, not the posting. */
const GIVE_UP_AFTER = 5;

/** Answers kept for kinds no longer on the list, so one put back asks nothing. */
const KEEP_REMOVED = 20;

async function pending(scope: AvoidWorkScope): Promise<PendingRow[]> {
	const { accounts: over, together } = await usedUpToday();
	if (together) return [];
	const which: SQL =
		'matchIds' in scope
			? sql`jm.id IN (${sqlJoin(scope.matchIds)})`
			: scope.except?.length
				? sql`jm.id NOT IN (${sqlJoin(scope.except)})`
				: sql`TRUE`;
	const limit = 'matchIds' in scope ? scope.matchIds.length : scope.limit;
	// Newest first: those are the ones someone is reading.
	return queryRawDirect<PendingRow>(sql`
		SELECT jm.id, p.user_id AS account, mc.avoid_work AS kinds, jm.avoid_work AS held,
			j.title, j.company, j.job_description AS description, j.company_description
		FROM match_config mc
		JOIN profiles p ON p.id = mc.profile_id
		JOIN users u ON u.id = p.user_id
		JOIN job_matches jm ON jm.profile_id = mc.profile_id
		JOIN jobs j ON j.id = jm.job_id
		WHERE mc.avoid_work IS NOT NULL
		AND ${which}
		AND ${over.length > 0 ? sql`p.user_id NOT IN (${sqlJoin(over)})` : sql`TRUE`}
		AND ${mayCauseSpend({ background: !('matchIds' in scope) })}
		AND jm.skip_reason IS NULL
		AND j.status != 'archived'
		AND (
			jm.avoid_work IS NULL
			OR jm.avoid_work->>'asked' IS DISTINCT FROM ${AVOID_WORK_FINGERPRINT}
			OR EXISTS (
				SELECT 1 FROM jsonb_array_elements_text(mc.avoid_work) AS kind
				WHERE NOT jsonb_exists(jm.avoid_work->'answers', kind)
			)
		)
		ORDER BY jm.id DESC
		LIMIT ${limit}
	`);
}

/**
 * The answers the row should hold: what it had, less an older question's, plus the
 * open kinds. `onUsed` hears what the call took, also when its answer is no use.
 */
async function answersFor(
	row: PendingRow,
	onUsed: (tokens: number) => void
): Promise<AvoidWorkAnswers> {
	const held = row.held?.asked === AVOID_WORK_FINGERPRINT ? row.held.answers : {};
	const open = row.kinds.filter((kind) => !Object.hasOwn(held, kind));
	const removed = Object.entries(held).filter(([kind]) => !row.kinds.includes(kind));
	const kept = Object.entries(held).filter(([kind]) => row.kinds.includes(kind));
	const response = await systemOne(avoidWorkRequest(row, open));
	onUsed(response.usage.input_tokens);
	return {
		asked: AVOID_WORK_FINGERPRINT,
		answers: {
			...Object.fromEntries([...removed.slice(0, KEEP_REMOVED), ...kept]),
			...avoidWorkProbabilities(response, open)
		}
	};
}

/**
 * Ask what is still open in `scope` and store it. One failed job leaves the
 * others alone; `failed` names it, and its question stays open. The matches in
 * `judged` have new answers and want their preference fit worked out again.
 */
export async function judgeAvoidedWork(
	scope: AvoidWorkScope
): Promise<{ judged: number[]; failed: number[]; error: unknown }> {
	const judged: number[] = [];
	const failed: number[] = [];
	let error: unknown = null;
	if (!canJudgeWork()) return { judged, failed, error };
	if ('matchIds' in scope && scope.matchIds.length === 0) return { judged, failed, error };

	const queue = await pending(scope);
	const used = new Map<string, number>();
	let inARow = 0;
	const work = async () => {
		for (let row = queue.shift(); row; row = queue.shift()) {
			try {
				const { account } = row;
				const answers = await answersFor(row, (tokens) =>
					used.set(account, (used.get(account) ?? 0) + tokens)
				);
				// Not over what changed meanwhile: a job scored anew has another text,
				// and is asked about again.
				const stored = await queryRawDirect<{ id: number }>(sql`
					UPDATE job_matches SET avoid_work = ${JSON.stringify(answers)}::jsonb
					WHERE id = ${row.id}
					AND avoid_work IS NOT DISTINCT FROM ${row.held && JSON.stringify(row.held)}::jsonb
					RETURNING id
				`);
				if (stored.length > 0) judged.push(row.id);
				inARow = 0;
			} catch (err) {
				error = err;
				// The day's budget says nothing about this job, so it is not one that failed.
				if (err instanceof DailySpendLimitReached) queue.length = 0;
				else {
					failed.push(row.id);
					if (++inARow >= GIVE_UP_AFTER) queue.length = 0;
				}
			}
		}
	};
	await Promise.all(Array.from({ length: CONCURRENCY }, work));
	await countTokens(used);
	return { judged, failed, error };
}

/** `judgeAvoidedWork` for a match that was just stored, whose score stands without it. */
export async function judgeAvoidedWorkQuietly(matchId: number): Promise<void> {
	try {
		const { error } = await judgeAvoidedWork({ matchIds: [matchId] });
		if (error) throw error;
	} catch (err) {
		console.error(
			`[avoid-work] match ${matchId} was not checked, the worker will try again:`,
			err instanceof Error ? err.message : String(err)
		);
	}
}
