/**
 * The jobs of a full-account payload, put back: the one behind each
 * application, and the others the person chose to take along
 * (export-jobs.ts).
 *
 * A payload is a file someone uploads, and `jobs` is shared between the
 * profiles that hold a posting. So a job from a file never writes over a
 * posting that is already there:
 *
 * - a posting the account already holds at that address is reused as it is,
 *   and what the file says about it is not read;
 * - a job made for this profile alone, by an earlier run of the same import
 *   or by hand, is reused the same way, so an import run twice does not
 *   list a job twice;
 * - anything else is made new, for this profile alone (`created_manually`),
 *   like a job typed in by hand: no other account sees it, and nothing
 *   expires it.
 *
 * The profile then holds the job the way it held the original: an import
 * record where the original had one, and the saved or rejected mark. A job the
 * person added stays one they added. One a search found is marked as found
 * (`task`), since the nightly pick's cap counts only its own (`corpus`).
 * Holding one, the matcher scores it on this side, with this side's model.
 */
import { sql } from 'drizzle-orm';
import { dbDirect } from '#lib/server/db/index.ts';
import { job_importers, job_platforms, job_statuses, jobs } from '#lib/server/db/schema.ts';
import { JOB_TEXT_MAX_CHARS } from '#lib/server/jobs/edit-job.ts';
import { ownManualJobByUrl, seeableJobByUrl } from '#lib/server/jobs/job-access.ts';
import { JOB_COLUMNS } from './export-columns';
import { restored } from './export-rows';

export interface JobImportContext {
	profileId: number;
	userId: string;
	/** Platform ids by lower-cased name, filled as the import looks them up. */
	platforms: Map<string, number | null>;
}

export function newJobImportContext(profileId: number, userId: string): JobImportContext {
	return { profileId, userId, platforms: new Map() };
}

/** The platform with this name on this side, if it has one. */
async function platformByName(name: unknown, ctx: JobImportContext): Promise<number | null> {
	if (typeof name !== 'string' || !name.trim()) return null;
	const key = name.trim().toLowerCase();
	if (!ctx.platforms.has(key)) {
		const [row] = await dbDirect
			.select({ id: job_platforms.id })
			.from(job_platforms)
			.where(sql`lower(${job_platforms.name}) = ${key}`)
			.limit(1);
		ctx.platforms.set(key, row?.id ?? null);
	}
	return ctx.platforms.get(key) ?? null;
}

/**
 * Put one job of the payload back for the profile, and return its id here.
 * Null when the payload says nothing a job could be made from.
 */
export async function importJob(payload: unknown, ctx: JobImportContext): Promise<number | null> {
	if (!payload || typeof payload !== 'object' || Array.isArray(payload)) return null;
	const job = payload as Record<string, unknown>;
	const values = restored(jobs, JOB_COLUMNS, job);
	// As long as the app lets either be (jobs/edit-job.ts).
	for (const field of ['job_description', 'company_description'] as const) {
		const text = values[field];
		if (typeof text === 'string') values[field] = text.slice(0, JOB_TEXT_MAX_CHARS);
	}
	const url = typeof values.source_url === 'string' && values.source_url ? values.source_url : null;
	if (!url && !values.title && !values.company && !values.job_description) return null;

	let jobId: number | null = null;
	// A posting other profiles may hold too: never this profile's to edit.
	let shared = false;
	if (url) {
		jobId = await seeableJobByUrl(url, ctx.userId);
		shared = jobId !== null;
		jobId ??= await ownManualJobByUrl(url, ctx.profileId);
	}
	if (jobId === null) {
		const now = new Date();
		const [created] = await dbDirect
			.insert(jobs)
			.values({
				...values,
				job_platform_id: await platformByName(job.platform, ctx),
				created_manually: true,
				date_created: now,
				date_updated: now
			})
			.returning({ id: jobs.id });
		jobId = created.id;
	}

	const added = job.added;
	if (added === 'manual' || added === 'task' || added === 'corpus') {
		await dbDirect
			.insert(job_importers)
			.values({
				job_id: jobId,
				profile_id: ctx.profileId,
				source: added === 'manual' && !shared ? 'manual' : 'task'
			})
			.onConflictDoNothing({ target: [job_importers.job_id, job_importers.profile_id] });
	}

	const mark = job.mark;
	if (mark === 'saved' || mark === 'rejected') {
		const now = new Date();
		await dbDirect
			.insert(job_statuses)
			.values({
				job_id: jobId,
				profile_id: ctx.profileId,
				status: mark,
				date_created: now,
				date_updated: now
			})
			.onConflictDoNothing({ target: [job_statuses.profile_id, job_statuses.job_id] });
	}

	return jobId;
}
