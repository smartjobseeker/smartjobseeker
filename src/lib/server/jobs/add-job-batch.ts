/**
 * Several jobs added at once, from one paste or file, and undoing that.
 *
 * Phase 2 of adding jobs by hand (sjs-ops planning/ADD-JOBS-BY-HAND.md). The
 * add page splits the text into postings (`split-postings.ts`), has each one
 * extracted through /api/jobs/parse-description, and shows them as a list to
 * tick. What it posts back is the ticked postings, each with the fields the
 * list let the user correct and the parse token it got. This writes them,
 * each through `insertManualJob` like a single added job, under one batch id
 * on their `job_importers` rows, so the whole upload can be taken back.
 *
 * The list shows a few fields of each posting, not all of them, so the parse
 * fills every field the user did not send (`reviewed: false`). A field the
 * list shows and the user cleared therefore comes back from the parse; the
 * job page is where a field is cleared for good.
 */

import { randomUUID } from 'node:crypto';
import { and, eq, isNotNull } from 'drizzle-orm';
import { db } from '#lib/server/db/index.ts';
import { job_importers, jobs } from '#lib/server/db/schema.ts';
import { parseCacheKey, recallParse } from '#lib/server/jobs/parse-cache.ts';
import {
	insertManualJob,
	parsePastedPosting,
	type ManualJobInput
} from '#lib/server/jobs/add-manual-job.ts';
import { deleteUnheldManualJobs } from '#lib/server/jobs/manual-jobs.ts';
import { MAX_POSTINGS } from '#lib/server/jobs/split-postings.ts';
import { findHeldDuplicate, type HeldDuplicate } from '#lib/server/jobs/held-duplicate.ts';
import type { ParsedJobDescription } from '#lib/server/jobs/parse-job-description.ts';
import type { FoundPosting } from '#lib/found-postings.ts';

/** One ticked posting from the review list. */
export interface BatchPosting {
	job: ManualJobInput;
	/** From /api/jobs/parse-description; resolves only for this exact text. */
	parseToken: string | null;
	/** Extraction already ran on this text and failed: don't pay to fail again. */
	parseFailed: boolean;
}

/** UUID shape, so a hand-written URL cannot reach the query with anything else. */
export function isBatchId(value: string | null | undefined): value is string {
	return !!value && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(value);
}

/**
 * Write the postings as jobs of this profile, in the order given, under one
 * new batch id. Each is matched like any job added by hand. Returns the id
 * and the new jobs' ids.
 *
 * One at a time rather than in one transaction, as a single add is: a
 * posting whose write fails leaves the ones before it added and undoable.
 */
export async function addJobBatch(
	profileId: number,
	postings: BatchPosting[],
	now: Date = new Date()
): Promise<{ batchId: string; jobIds: number[] }> {
	if (postings.length > MAX_POSTINGS) {
		throw new Error(`At most ${MAX_POSTINGS} postings can be added at once`);
	}
	const batchId = randomUUID();
	const jobIds: number[] = [];
	for (const posting of postings) {
		const description = posting.job.job_description ?? '';
		let parsed =
			description && posting.parseToken === parseCacheKey(profileId, description)
				? recallParse(posting.parseToken)
				: null;
		// The cache is per process and lasts half an hour. A list left open
		// longer, or answered by another app node, is parsed again here.
		if (!parsed && description && !posting.parseFailed) {
			parsed = await parsePastedPosting(description, {
				profileId,
				sourceUrl: posting.job.source_url
			});
		}
		jobIds.push(await insertManualJob(profileId, posting.job, parsed, false, now, batchId));
	}
	return { batchId, jobIds };
}

/** How many postings are read at once when nobody is watching a list fill in. */
const PARSE_AT_ONCE = 4;

/** Run `work` over `items`, at most `limit` at a time, keeping their order. */
async function inTurns<T, R>(items: T[], limit: number, work: (item: T) => Promise<R>) {
	const results: R[] = new Array(items.length);
	let next = 0;
	const worker = async () => {
		while (next < items.length) {
			const i = next++;
			results[i] = await work(items[i]);
		}
	};
	await Promise.all(Array.from({ length: Math.min(limit, items.length) }, worker));
	return results;
}

/** What `addFoundPostings` did with each posting. */
export interface FoundPostingsAdded {
	/** Null when every posting was already held and nothing was added. */
	batchId: string | null;
	added: { id: number; title: string | null; company: string | null }[];
	/** Postings the profile already held a job for, with that job. */
	held: { title: string | null; company: string | null; job: HeldDuplicate }[];
	/** Added with only their text, because extraction failed on them. */
	unread: number;
	/** Left out: neither the data nor extraction found a title or a company. */
	untitled: number;
}

/**
 * Add postings found without a person to review them: `add_jobs` over MCP.
 *
 * What the add page does across three requests, in one: read each posting
 * (four at a time, since nobody is watching a list fill in), keep the
 * fields the data stated over what extraction read, and write them under one
 * batch id so the upload can be taken back as a whole.
 *
 * Two things it does that the page leaves to the person, who sees the list:
 * a posting the profile already holds a job for is skipped rather than added
 * again, since an agent reading the same mail twice is the likeliest way for
 * one to arrive twice; and one with neither a title nor a company is left
 * out, since it is not a posting.
 */
export async function addFoundPostings(
	profileId: number,
	postings: FoundPosting[],
	now: Date = new Date()
): Promise<FoundPostingsAdded> {
	if (postings.length > MAX_POSTINGS) {
		throw new Error(`At most ${MAX_POSTINGS} postings can be added at once`);
	}
	const parses = await inTurns(postings, PARSE_AT_ONCE, (posting) =>
		posting.text
			? parsePastedPosting(posting.text, {
					profileId,
					sourceUrl: posting.given?.source_url ?? null
				})
			: Promise.resolve(null)
	);

	const result: FoundPostingsAdded = {
		batchId: null,
		added: [],
		held: [],
		unread: 0,
		untitled: 0
	};
	for (const [i, posting] of postings.entries()) {
		const parsed: ParsedJobDescription | null = parses[i];
		const job: ManualJobInput = { ...posting.given, job_description: posting.text || null };
		const title = job.title ?? parsed?.title ?? null;
		const company = job.company ?? parsed?.company ?? null;

		// A short text skips the split, so whatever was sent reaches here as one
		// posting. With no title and no company it is not one, and a row with
		// neither is a blank line in the jobs list that nobody asked for.
		if (!title && !company) {
			result.untitled++;
			continue;
		}

		// After each add, not all at the start: the same posting twice in one
		// upload is caught by its first copy.
		const duplicate = await findHeldDuplicate(profileId, {
			source_url: job.source_url ?? parsed?.source_url ?? null,
			title,
			company
		});
		if (duplicate) {
			result.held.push({ title, company, job: duplicate });
			continue;
		}

		result.batchId ??= randomUUID();
		const id = await insertManualJob(profileId, job, parsed, false, now, result.batchId);
		result.added.push({ id, title, company });
		if (!parsed) result.unread++;
	}
	return result;
}

/** The jobs a batch added that the profile still holds, in the order added. */
export async function listJobBatch(profileId: number, batchId: string) {
	return db
		.select({
			id: jobs.id,
			title: jobs.title,
			company: jobs.company,
			office_location: jobs.office_location,
			closes_on: jobs.closes_on
		})
		.from(job_importers)
		.innerJoin(jobs, eq(jobs.id, job_importers.job_id))
		.where(and(eq(job_importers.profile_id, profileId), eq(job_importers.batch_id, batchId)))
		.orderBy(jobs.id);
}

/**
 * Take a batch back: the profile stops holding every job it added, and a job
 * nobody else holds now is deleted with its match. A job the profile has
 * since applied to stays, held by the application, which is counted as kept.
 */
export async function undoJobBatch(
	profileId: number,
	batchId: string
): Promise<{ removed: number; kept: number }> {
	const released = await db
		.delete(job_importers)
		.where(
			and(
				eq(job_importers.profile_id, profileId),
				eq(job_importers.batch_id, batchId),
				isNotNull(job_importers.batch_id)
			)
		)
		.returning({ job_id: job_importers.job_id });
	const ids = released.map((r) => r.job_id);
	const removed = await deleteUnheldManualJobs(ids);
	return { removed, kept: ids.length - removed };
}
