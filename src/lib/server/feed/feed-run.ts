/**
 * A feed search task's run: the browser-free half of planning/ATS-FEEDS.md.
 *
 * The task's platform has `fetch_mode = 'feed'`. Instead of opening the site,
 * the run queries `ats_postings`, the corpus the ATS sweep maintains, with the
 * task's keywords, filters and countries, and promotes each hit into `jobs`
 * through `upsertJob`, the same door every scraped job comes through. From
 * there everything is an ordinary imported job: the `job_importers` link, the
 * match trigger, the run items on the task page, the credit charge.
 *
 * Skills, responsibilities and soft skills come from the one existing
 * `extract_job_data` call over the posting's text, run the first time any
 * profile promotes a posting and charged to that profile's user as tokens, as
 * a scrape is. A posting a profile already promoted costs nothing to link
 * again. The provider's typed fields win over the model's guesses.
 *
 * Status, items and cancellation follow the scraper's conventions so the task
 * page needs no new states: `running` → `success` / `partial` / `error` /
 * `cancelled`, items `pending` → `completed` / `error` / `cancelled`.
 */
import { and, dbDirect as db, eq, inArray, sql } from '#lib/server/db/index.ts';
import {
	ats_postings,
	job_importers,
	search_task_run_items,
	search_task_runs,
	search_tasks
} from '#lib/server/db/schema.ts';
import { parseJobDescriptionResult } from '#lib/server/jobs/parse-job-description.ts';
import {
	withoutListedPeopleIn,
	withoutListedPeopleInFields
} from '#lib/server/jobs/listed-people.ts';
import { readReach } from '#lib/server/job/preference-fit-store.ts';
import { triggerMatchForImport } from '#lib/server/job/match-trigger.ts';
import { chargeCredits } from '#lib/server/billing/credits.ts';
import { spendBlock } from '#lib/server/ai-chat/utils.ts';
import { isFatalLLMError } from '#lib/server/llm/index.ts';
import {
	getRunningStatus,
	importErrorStatus,
	importOutcomeStatus,
	JobCancelledError,
	shouldAbortRun,
	updateRunStatus,
	type RunContext,
	type StatusUpdate
} from '#lib/server/import-runs/run-status.ts';
import {
	markItemCompleted,
	markItemError,
	markItemSkipped,
	markRemainingItemsSkipped
} from '#lib/server/import-runs/run-items.ts';
import { stoppedByItsOwner, stoppedMessage } from '#lib/server/import-tasks/stop-run.ts';
import { setRunLogger } from '#lib/server/import-runs/run-log.ts';
import { createRunLogger } from '#lib/server/import-runs/run-logger.ts';
import { assertStillOpen, PostingClosedError } from '#lib/server/ats/still-open.ts';
import { upsertJob } from '#lib/server/jobs/upsert-job.ts';
import {
	describeCriteria,
	feedCriteriaFrom,
	postingToJobData,
	withReach,
	type FeedCriteria
} from './feed-query.js';
import { searchWords } from './search-words.js';

export interface FeedRunResult {
	jobsProcessed: number;
}

/** A feed run's base price; one more per newly linked job. No browser, so no time term. */
export const FEED_IMPORT_BASE_CREDITS = 2;

type Hit = typeof ats_postings.$inferSelect;

function sqlList(values: string[]) {
	return sql.join(
		values.map((v) => sql`${v}`),
		sql`, `
	);
}

const TITLE = sql`to_tsvector('simple', p.title)`;
const asQuery = (words: string) => sql`websearch_to_tsquery('simple', ${words})`;
/** Every one of these is needed. */
const allOf = (words: string[]) => sql`(${sql.join(words.map(asQuery), sql` && `)})`;

/**
 * The keywords as a condition and an order: every word as it was typed, or
 * written another way in the title (`search-words.ts`). The postings with the
 * most of the words in their title come first. `simple` is the config the
 * tsvector was built with.
 */
function keywordSearch(terms: string) {
	const asTyped = asQuery(terms);
	const other = searchWords(terms);
	const needed = other ? allOf(other.words) : asTyped;
	const inTitle = (other?.words ?? terms.split(/\s+/).filter(Boolean)).map(
		(word) => sql`(${TITLE} @@ ${asQuery(word)})::int`
	);
	return {
		matches: other
			? sql`p.tsv @@ ${needed} AND (p.tsv @@ ${asTyped} OR ${TITLE} @@ ${allOf(other.varied)})`
			: sql`p.tsv @@ ${asTyped}`,
		rank: sql`(${sql.join(inTitle, sql` + `)}) DESC, ts_rank(p.tsv, ${needed}) DESC`
	};
}

/**
 * The corpus query. Typed columns filter exactly; the keywords are
 * `keywordSearch`. A set country filter also admits remote postings that name no place
 * when the task said "remote", and those for other countries when the profile
 * wants them. `skip_existing` leaves out postings this profile
 * already has as a job.
 */
export async function queryPostings(
	c: FeedCriteria,
	profileId: number,
	skipExisting: boolean,
	provider: string
): Promise<Hit[]> {
	// The task's platform is one ATS (its `job_platforms.key` is the provider),
	// so a task on Greenhouse searches Greenhouse boards, as its name says.
	const where = [sql`b.provider = ${provider}`, sql`p.closed_at IS NULL`];
	const search = c.terms ? keywordSearch(c.terms) : null;
	if (search) where.push(search.matches);
	// A null typed column is "the provider did not say", not a mismatch: Ashby
	// and Lever carry no seniority, Greenhouse no workplace. Unknown passes
	// here; the extraction on promotion fills the field and the match-time
	// eligibility check enforces it, the way a dropped filter is backstopped
	// for a browser-imported job. The first trial run excluded every Ashby posting on
	// a seniority filter nothing could have satisfied.
	const typed = (col: ReturnType<typeof sql>, values: string[]) =>
		sql`(${col} IS NULL OR ${col} IN (${sqlList(values)}))`;
	if (c.workLocations.length) where.push(typed(sql`p.work_location`, c.workLocations));
	if (c.employmentTypes.length) where.push(typed(sql`p.employment_type`, c.employmentTypes));
	if (c.hoursCommitments.length) where.push(typed(sql`p.hours_commitment`, c.hoursCommitments));
	if (c.experienceLevels.length) where.push(typed(sql`p.experience_level`, c.experienceLevels));
	if (c.sinceDays) where.push(sql`p.published_at > now() - make_interval(days => ${c.sinceDays})`);
	if (c.countries.length) {
		const wanted = sql`ARRAY[${sqlList(c.countries)}]::text[]`;
		// A region ("Remote - EMEA") counts for a remote or unstated posting,
		// not for an office somewhere in it (2026-11-15).
		const inCountries = sql`(p.country_codes && ${wanted} OR (p.region_countries && ${wanted} AND (p.work_location = 'remote' OR p.work_location IS NULL)))`;
		const heldToNoPlace = c.remoteAbroad
			? sql``
			: sql` AND p.country_codes = '{}' AND p.region_countries = '{}'`;
		where.push(
			c.remoteAnywhere
				? sql`(${inCountries} OR (p.work_location = 'remote'${heldToNoPlace}))`
				: inCountries
		);
	}
	if (skipExisting) {
		where.push(
			sql`(p.job_id IS NULL OR NOT EXISTS (SELECT 1 FROM job_importers ji WHERE ji.job_id = p.job_id AND ji.profile_id = ${profileId}))`
		);
	}
	const rank = search ? sql`${search.rank},` : sql``;
	const result = await db.execute(
		sql`SELECT p.* FROM ats_postings p JOIN ats_boards b ON b.id = p.board_id
		    WHERE ${sql.join(where, sql` AND `)}
		    ORDER BY ${rank} p.published_at DESC NULLS LAST, p.id DESC LIMIT ${c.limit}`
	);
	return result.rows as Hit[];
}

async function loadTask(searchTaskId: number) {
	const task = await db.query.search_tasks.findFirst({
		where: eq(search_tasks.id, searchTaskId),
		with: { job_platform: true, profile: { columns: { id: true, user_id: true } } }
	});
	if (!task) throw new Error(`Search task ${searchTaskId} not found`);
	if (!task.job_platform) throw new Error(`Search task ${searchTaskId} has no platform`);
	if (task.job_platform.fetch_mode !== 'feed') {
		throw new Error(`Search task ${searchTaskId} is on a browser platform, not a feed`);
	}
	if (!task.profile?.user_id) throw new Error(`Search task ${searchTaskId} has no owner`);
	return task;
}

async function finishCancelled(ctx: RunContext) {
	const message = await stoppedMessage(ctx.runId, 'Stopped by user');
	await db
		.update(search_task_runs)
		.set({ status: 'cancelled', error_message: message, finished_at: new Date() })
		.where(eq(search_task_runs.id, ctx.runId));
	await db
		.update(search_task_run_items)
		.set({ status: 'cancelled' })
		.where(
			and(
				eq(search_task_run_items.run_id, ctx.runId),
				inArray(search_task_run_items.status, ['pending', 'processing'])
			)
		);
	await db
		.update(search_tasks)
		.set({ status: 'idle', status_message: message, date_updated: new Date() })
		.where(eq(search_tasks.id, ctx.searchTaskId));
}

/** The model could not read a posting; `cause` is the provider's error, when there was one. */
export class ExtractionFailedError extends Error {}

/** The account can pay for no more model calls, so the rest of the run cannot be read. */
class AccountBlockedError extends Error {}

/**
 * Whether a failed posting means every next one fails too, and with what: the
 * provider refuses calls, or the account has used up its plan. Null when it
 * was about this posting.
 */
async function endOfRunError(err: unknown, profileId: number): Promise<Error | null> {
	if (!(err instanceof ExtractionFailedError)) return null;
	if (isFatalLLMError(err.cause)) return err;
	const blocked = await spendBlock(profileId);
	return blocked ? new AccountBlockedError(blocked, { cause: err }) : null;
}

/** The status of a run that ended early, with the jobs it had already brought in. */
function endedEarlyStatus(err: unknown, completed: number): StatusUpdate {
	const status = importErrorStatus(err);
	if (err instanceof AccountBlockedError) status.status_message = err.message;
	if (completed === 0) return status;
	return {
		...importOutcomeStatus(completed, 1),
		status_message: `${completed} ${completed === 1 ? 'job' : 'jobs'} imported, then stopped: ${status.status_message}`
	};
}

/**
 * Promote one hit: extract once if nobody has, upsert, link to the profile.
 * Returns the job id and whether this profile is new to the job. Exported
 * for the corpus funnel's measurement (planning/CORPUS-MATCHING.md), which
 * promotes its picks the way a feed task does and has no run to log to.
 *
 * A posting the model could not read is not stored, and throws. It would have
 * no skills to match on, and everyone who met the posting later would be given
 * that job instead of a new try. Left alone, the next run tries it again.
 */
export async function promote(
	hit: Hit,
	profileId: number,
	platformId: number
): Promise<{ jobId: number; created: boolean; linked: boolean }> {
	if (hit.job_id) {
		const linked = await db
			.insert(job_importers)
			.values({ job_id: hit.job_id, profile_id: profileId })
			.onConflictDoNothing({ target: [job_importers.job_id, job_importers.profile_id] })
			.returning({ id: job_importers.id });
		if (linked.length) await triggerMatchForImport(profileId, hit.job_id);
		return { jobId: hit.job_id, created: false, linked: linked.length > 0 };
	}

	await assertStillOpen(hit);

	// The feed's posting was checked against the list of people who asked to
	// be taken out of postings when it was stored. Checked again here, text and
	// title, company and location, before a model reads them: the list can have
	// grown since.
	const { parsed, failure } = await parseJobDescriptionResult(
		await withoutListedPeopleIn(hit.content_text),
		{
			profileId,
			sourceUrl: hit.source_url,
			searchContext: await withoutListedPeopleInFields({
				title: hit.title,
				company: hit.company_name ?? undefined,
				location: hit.location_text ?? undefined
			})
		}
	);
	if (!parsed) {
		throw new ExtractionFailedError(
			`The posting could not be read: ${failure?.message ?? 'no result'}`,
			{ cause: failure?.cause }
		);
	}
	const result = await upsertJob(
		postingToJobData(hit, parsed),
		hit.source_url,
		platformId,
		null,
		profileId
	);
	await db
		.update(ats_postings)
		.set({ job_id: result.id })
		.where(and(eq(ats_postings.id, hit.id), sql`${ats_postings.job_id} IS NULL`));
	if (result.id == null) {
		throw new Error(`upsertJob stored nothing: ${result.skipReason ?? 'skipped'}`);
	}
	return { jobId: result.id, created: !!result.created, linked: true };
}

/**
 * What a run that ended early costs: the jobs it brought in, and the base with
 * them when it ended on the person's side (they stopped it, or their plan ran
 * out) and not on ours. A run that brought in nothing costs nothing.
 */
function endedEarlyCost(newlyLinked: number, theirSide: boolean): number {
	if (newlyLinked === 0) return 0;
	return newlyLinked + (theirSide ? FEED_IMPORT_BASE_CREDITS : 0);
}

export async function runFeedImport(ctx: RunContext, signal?: AbortSignal): Promise<FeedRunResult> {
	const log = createRunLogger(ctx.runId);
	setRunLogger(ctx.runId);
	let completed = 0;
	let newlyLinked = 0;
	let userId: string | null = null;
	/** Never throws: the run is over by then, however it ended. */
	const charge = async (cost: number) => {
		if (!userId || cost <= 0) return;
		try {
			await chargeCredits(userId, cost, 'feed_import', `Feed import: ${newlyLinked} jobs`, {
				runId: ctx.runId,
				searchTaskId: ctx.searchTaskId,
				jobsProcessed: completed,
				newlyLinked,
				cost
			});
		} catch (err) {
			log.warn(`Could not charge ${cost} credits: ${err instanceof Error ? err.message : err}`);
		}
	};
	try {
		await updateRunStatus(ctx, getRunningStatus('Searching career-site feeds'));
		const task = await loadTask(ctx.searchTaskId);
		const profileId = task.profile_id;
		userId = task.profile!.user_id!;
		const platformId = task.job_platform!.id;
		const criteria = withReach(feedCriteriaFrom(task), await readReach(profileId));
		log.info(`Feed search on ${task.job_platform!.name}: ${describeCriteria(criteria)}`, {
			audience: 'user'
		});
		if (criteria.unreadLocations.length) {
			log.warn(
				`Could not read these as countries and ignored them: ${criteria.unreadLocations.join(', ')}`,
				{ audience: 'user' }
			);
		}

		const hits = await queryPostings(
			criteria,
			profileId,
			task.skip_existing,
			task.job_platform!.key
		);
		log.info(`${hits.length} matching postings in the corpus`, { audience: 'user' });
		if (hits.length) {
			await db.insert(search_task_run_items).values(
				hits.map((h, i) => ({
					run_id: ctx.runId,
					position: i + 1,
					title: h.title.slice(0, 500),
					company: h.company_name?.slice(0, 255) ?? null,
					location: h.location_text?.slice(0, 255) ?? null,
					source_url: h.source_url.slice(0, 2048),
					status: 'pending',
					created_at: new Date()
				}))
			);
		}

		let failed = 0;
		for (const [i, hit] of hits.entries()) {
			if (await shouldAbortRun(ctx.runId, signal)) throw new JobCancelledError();
			const position = i + 1;
			try {
				const r = await promote(hit, profileId, platformId);
				await markItemCompleted(ctx.runId, position, r.jobId, r.created);
				completed++;
				if (r.linked) newlyLinked++;
				log.info(
					`${r.created ? 'Imported' : r.linked ? 'Linked' : 'Already yours'}: ${hit.title} at ${hit.company_name ?? '?'}`,
					{ audience: 'user' }
				);
			} catch (err) {
				if (err instanceof JobCancelledError) throw err;
				if (err instanceof PostingClosedError) {
					await markItemSkipped(ctx.runId, position, err.message, hit.source_url);
					log.info(`Skipped: ${hit.title} at ${hit.company_name ?? '?'} has closed`, {
						audience: 'user'
					});
					continue;
				}
				failed++;
				const message = err instanceof Error ? err.message : String(err);
				await markItemError(ctx.runId, position, message.slice(0, 500), hit.source_url);
				log.error(`Failed on "${hit.title}": ${message}`);
				const ending = await endOfRunError(err, profileId);
				if (ending) throw ending;
			}
		}

		// A Stop during the last posting: the check above ran before it.
		if (await shouldAbortRun(ctx.runId, signal)) throw new JobCancelledError();

		if (completed === 0 && failed > 0) {
			// Nothing came of it, so nothing is charged.
			await updateRunStatus(ctx, {
				...importOutcomeStatus(0, failed),
				status_message:
					failed === 1
						? 'The one new posting could not be imported. The next run tries it again.'
						: `None of the ${failed} new postings could be imported. The next run tries them again.`
			});
			return { jobsProcessed: 0 };
		}
		await updateRunStatus(ctx, importOutcomeStatus(completed, failed));

		await charge(FEED_IMPORT_BASE_CREDITS + newlyLinked);
		return { jobsProcessed: completed };
	} catch (err) {
		if (err instanceof JobCancelledError) {
			log.info('Stopped by user', { audience: 'user' });
			// Asked first: finishing writes over what tells.
			const byOwner = await stoppedByItsOwner(ctx.runId);
			await finishCancelled(ctx);
			await charge(endedEarlyCost(newlyLinked, byOwner));
			throw err;
		}
		const status = endedEarlyStatus(err, completed);
		await updateRunStatus(ctx, status);
		await markRemainingItemsSkipped(ctx.runId, `Not reached: ${status.status_message}`);
		await charge(endedEarlyCost(newlyLinked, err instanceof AccountBlockedError));
		throw err;
	} finally {
		setRunLogger(null);
	}
}
