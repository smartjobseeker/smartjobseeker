/**
 * The jobs in the full-account export.
 *
 * The export is how an account moves to another instance, its own included.
 * Until 2026-12-13 an application took its job along as a title, a company
 * and an address, and the import made a bare job from those: the application
 * arrived without what was asked for, and so did the CVs, cheat sheets and
 * interview prep made from it. No other job travelled at all.
 *
 * Now the job behind every application travels whole, always. The rest of
 * the profile's list travels by the person's choice (`ExportJobsChoice`): the
 * jobs they added or saved by default, every job if they ask, none if they
 * ask. A search's finds are left out by default because the instance they
 * move to searches again, and scores every job it is given: a thousand found
 * jobs are a thousand model calls there.
 *
 * Only jobs the profile holds travel (jobs/job-access.ts): ones it imported or
 * applied to. A match row or a saved mark on a job it no longer holds is what
 * the old shared pool left behind, and is not a way in.
 *
 * Match scores and their explanations stay behind: the other side scores with
 * its own model and settings, and a copied score would disagree with every
 * score it makes itself.
 */
import { eq, getTableColumns, inArray } from 'drizzle-orm';
import { dbDirect } from '#lib/server/db/index.ts';
import {
	applications,
	job_importers,
	job_platforms,
	job_statuses,
	jobs
} from '#lib/server/db/schema.ts';
import { JOB_COLUMNS } from './export-columns';
import { carried } from './export-rows';
import type { ExportedJob, ExportJobsChoice } from './types';

/** Rows read per query when the list is long. */
const CHUNK = 500;

/** The carried columns of `jobs`, plus what the mapping reads beside them. */
function jobSelection() {
	const all = getTableColumns(jobs);
	const picked: Record<string, (typeof all)[keyof typeof all]> = {
		id: all.id,
		job_platform_id: all.job_platform_id
	};
	for (const [column, carry] of Object.entries(JOB_COLUMNS)) {
		if (carry) picked[column] = all[column as keyof typeof all];
	}
	return picked;
}

/** How the profile holds each of its jobs, and what it marked them. */
interface Holding {
	added?: ExportedJob['added'];
	mark?: ExportedJob['mark'];
}

function asAdded(source: unknown): ExportedJob['added'] {
	return source === 'manual' || source === 'task' || source === 'corpus' ? source : undefined;
}

function asMark(status: unknown): ExportedJob['mark'] {
	return status === 'saved' || status === 'rejected' ? status : undefined;
}

/** Every job the profile holds by an import, and its marks, by job id. */
async function holdings(profileId: number): Promise<Map<number, Holding>> {
	const [imports, marks] = await Promise.all([
		dbDirect
			.select({ job_id: job_importers.job_id, source: job_importers.source })
			.from(job_importers)
			.where(eq(job_importers.profile_id, profileId)),
		dbDirect
			.select({ job_id: job_statuses.job_id, status: job_statuses.status })
			.from(job_statuses)
			.where(eq(job_statuses.profile_id, profileId))
	]);
	const out = new Map<number, Holding>();
	for (const row of imports) out.set(row.job_id, { added: asAdded(row.source) });
	for (const row of marks) {
		const mark = asMark(row.status);
		const held = out.get(row.job_id);
		// A mark on a job the profile does not hold is not one it may carry out.
		if (mark && held) held.mark = mark;
	}
	return out;
}

/** The platforms' names, by id. */
async function platformNames(ids: number[]): Promise<Map<number, string>> {
	if (ids.length === 0) return new Map();
	const rows = await dbDirect
		.select({ id: job_platforms.id, name: job_platforms.name })
		.from(job_platforms)
		.where(inArray(job_platforms.id, ids));
	return new Map(rows.map((row) => [row.id, row.name]));
}

/** These jobs as the payload carries them, in the order asked for. */
async function exportJobs(
	ids: number[],
	held: Map<number, Holding>
): Promise<Map<number, ExportedJob>> {
	const rows: Record<string, unknown>[] = [];
	for (let at = 0; at < ids.length; at += CHUNK) {
		const chunk = ids.slice(at, at + CHUNK);
		rows.push(...(await dbDirect.select(jobSelection()).from(jobs).where(inArray(jobs.id, chunk))));
	}
	const platforms = await platformNames([
		...new Set(
			rows.map((row) => row.job_platform_id).filter((id): id is number => typeof id === 'number')
		)
	]);
	const out = new Map<number, ExportedJob>();
	for (const row of rows) {
		const job: ExportedJob = carried(row, JOB_COLUMNS);
		const platform =
			typeof row.job_platform_id === 'number' ? platforms.get(row.job_platform_id) : undefined;
		if (platform) job.platform = platform;
		const holding = held.get(row.id as number);
		if (holding?.added) job.added = holding.added;
		if (holding?.mark) job.mark = holding.mark;
		out.set(row.id as number, job);
	}
	return out;
}

/**
 * The profile's jobs for its export: `forApplications` the ones its
 * applications point at, by job id, and `others` the jobs it holds and did
 * not apply to, as `choice` says.
 */
export async function buildJobsExport(
	profileId: number,
	choice: ExportJobsChoice = 'kept'
): Promise<{ forApplications: Map<number, ExportedJob>; others: ExportedJob[] }> {
	const [held, applied] = await Promise.all([
		holdings(profileId),
		dbDirect
			.select({ job_id: applications.job_id })
			.from(applications)
			.where(eq(applications.profile_id, profileId))
	]);
	const appliedIds = new Set(
		applied.map((row) => row.job_id).filter((id): id is number => id !== null)
	);
	const others = [...held.entries()]
		.filter(([id]) => !appliedIds.has(id))
		.filter(([, holding]) => keeps(choice, holding))
		.map(([id]) => id)
		.sort((a, b) => a - b);

	const exported = await exportJobs([...appliedIds, ...others], held);
	const forApplications = new Map<number, ExportedJob>();
	for (const id of appliedIds) {
		const job = exported.get(id);
		if (job) forApplications.set(id, job);
	}
	return {
		forApplications,
		others: others.flatMap((id): ExportedJob[] => {
			const job = exported.get(id);
			return job ? [job] : [];
		})
	};
}

/** Whether a job the profile holds and did not apply to travels under `choice`. */
function keeps(choice: ExportJobsChoice, holding: Holding): boolean {
	if (choice === 'all') return true;
	if (choice === 'applied') return false;
	return holding.added === 'manual' || holding.mark === 'saved';
}

/**
 * How many jobs each choice adds beside the applied ones, for the export page,
 * and how many the applications take along themselves (`applied`).
 */
export async function countExportableJobs(
	profileId: number
): Promise<{ applied: number; kept: number; all: number }> {
	const [held, applied] = await Promise.all([
		holdings(profileId),
		dbDirect
			.select({ job_id: applications.job_id })
			.from(applications)
			.where(eq(applications.profile_id, profileId))
	]);
	const appliedIds = new Set(applied.flatMap((row) => (row.job_id == null ? [] : [row.job_id])));
	let kept = 0;
	let all = 0;
	for (const [id, holding] of held) {
		if (appliedIds.has(id)) continue;
		all++;
		if (keeps('kept', holding)) kept++;
	}
	return { applied: appliedIds.size, kept, all };
}
