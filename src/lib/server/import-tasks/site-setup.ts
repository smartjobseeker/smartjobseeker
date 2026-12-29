/**
 * Starting the setup of a site that a user added, and what came of it. The worker
 * does the looking (cloud `search-form-probe/`) and saves what it found.
 */
import { and, count, desc, eq, gte, inArray, isNull, lt, sql } from 'drizzle-orm';
import { SITE_SETUPS_A_DAY, type SiteSetup } from '#lib/import-tasks/site-setup.ts';
import { getBalance, outOfCreditsMessage } from '#lib/server/billing/credits.ts';
import { dbDirect as db } from '#lib/server/db/index.ts';
import { search_form_probe_runs, search_tasks, users } from '#lib/server/db/schema.ts';
import { isTheirsAlone } from '#lib/server/job-platforms/own-draft.ts';
import { isPublicHttpUrl } from '#lib/server/net/public-url.ts';
import { addSearchFormProbeJob } from '#lib/server/queue/search-form-probe-queue.ts';
import { type ImportTaskUser, type Refused, refuse } from './outcome.ts';
import { deviceForTask, needsDevice, taskBlockers } from './task-blockers.ts';
import { MIN_RUN_CREDITS } from './unpaid-run.ts';

const DAY_MS = 24 * 60 * 60 * 1000;
/** Longer than one takes, the wait for others included. After it, a worker died on it. */
const GIVEN_UP_MS = 10 * 60 * 1000;
const UNFINISHED = ['queued', 'running', 'cancelling'];

const stopped = (startedAt: Date) => Date.now() - startedAt.getTime() > GIVEN_UP_MS;

export async function startSiteSetup(
	taskId: number,
	user: ImportTaskUser
): Promise<{ ok: true } | Refused> {
	const task = await db.query.search_tasks.findFirst({
		where: eq(search_tasks.id, taskId),
		with: { profile: { columns: { user_id: true } }, job_platform: true }
	});
	if (!task) return refuse(404, 'Import task not found');
	if (task.profile.user_id !== user.id) return refuse(403, 'Not authorized for this task');
	if (user.is_demo) return refuse(403, "Setting up a site isn't available in demo mode");
	const site = task.job_platform;
	if (!site || !(await isTheirsAlone(site.id, user.id))) {
		return refuse(403, 'Only a site you added yourself can be set up');
	}
	if (!isPublicHttpUrl(site.search_page_url || site.url)) {
		return refuse(400, "The site's address can't be opened");
	}
	if (!needsDevice(task)) return refuse(400, 'This task does not use a browser of yours');
	const device = await deviceForTask(task, user.id);
	const blockers = taskBlockers(task, device);
	if (!device || blockers.length > 0) {
		return refuse(400, blockers.map((b) => b.detail).join(' ') || 'Connect a device first');
	}
	// A setup writes no device run, so a shared device's limits on runs would not
	// hold for it: it opens a page in the owner's browser on the owner's line.
	if (device.isShared) {
		return refuse(403, 'A site can only be set up on a browser of your own');
	}

	const isStaff = !!user.is_staff || !!user.is_admin;
	if (!isStaff) {
		const balance = await getBalance(user.id, { background: true });
		if (balance.available < MIN_RUN_CREDITS) return refuse(403, outOfCreditsMessage(balance));
	}

	// Counted and added in one go, or two clicks at once would both be let in.
	const run = await db.transaction(async (tx) => {
		await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${`site-setup:${user.id}`}))`);
		// By who and what, not by task: the rows outlive a deleted task, so
		// deleting one neither resets the day's count nor frees the one running.
		const theirs = and(
			eq(search_form_probe_runs.triggered_by_user_id, user.id),
			eq(search_form_probe_runs.kind, 'site_check')
		);
		const [busy] = await tx
			.select({ id: search_form_probe_runs.id })
			.from(search_form_probe_runs)
			.where(
				and(
					theirs,
					inArray(search_form_probe_runs.status, UNFINISHED),
					gte(search_form_probe_runs.started_at, new Date(Date.now() - GIVEN_UP_MS))
				)
			)
			.limit(1);
		if (busy) return refuse(409, 'A site is being set up already. Wait until that is done.');
		const [{ today }] = await tx
			.select({ today: count() })
			.from(search_form_probe_runs)
			.where(and(theirs, gte(search_form_probe_runs.started_at, new Date(Date.now() - DAY_MS))));
		if (!isStaff && today >= SITE_SETUPS_A_DAY) {
			return refuse(
				429,
				`You can set up a site ${SITE_SETUPS_A_DAY} times a day. Try again tomorrow.`
			);
		}
		const [added] = await tx
			.insert(search_form_probe_runs)
			.values({
				platform_id: site.id,
				kind: 'site_check',
				search_task_id: taskId,
				target_url: site.search_page_url || site.url,
				status: 'queued',
				triggered_by_user_id: user.id,
				sjsbrowser_api_key_id: device.apiKeyId
			})
			.returning();
		return added;
	});
	if ('ok' in run) return run;

	try {
		const job = await addSearchFormProbeJob({
			discoveryRunId: run.id,
			targetUrl: run.target_url,
			triggeredByUserId: user.id
		});
		await db
			.update(search_form_probe_runs)
			.set({ bullmq_job_id: job.id ?? null })
			.where(eq(search_form_probe_runs.id, run.id));
	} catch (err) {
		await db
			.update(search_form_probe_runs)
			.set({ status: 'error', finished_at: new Date(), error_message: 'It could not be started.' })
			.where(eq(search_form_probe_runs.id, run.id));
		throw err;
	}
	return { ok: true };
}

/** The last setup of this task's site from this task, or null when there was none. */
export async function lastSiteSetup(taskId: number, platformId: number): Promise<SiteSetup | null> {
	const [run] = await db
		.select({
			status: search_form_probe_runs.status,
			error: search_form_probe_runs.error_message,
			findings: search_form_probe_runs.findings,
			startedAt: search_form_probe_runs.started_at
		})
		.from(search_form_probe_runs)
		.where(
			and(
				eq(search_form_probe_runs.search_task_id, taskId),
				// The task may have been moved to another site since.
				eq(search_form_probe_runs.platform_id, platformId)
			)
		)
		.orderBy(desc(search_form_probe_runs.id))
		.limit(1);
	if (!run) return null;
	if (run.status === 'success' && run.findings.site_check) {
		return { status: 'done', message: null, check: run.findings.site_check };
	}
	if (UNFINISHED.includes(run.status) && !stopped(run.startedAt)) {
		return { status: 'working', message: null, check: null };
	}
	return {
		status: 'failed',
		message: (run.status === 'error' && run.error) || 'It stopped before it was done.',
		check: null
	};
}

/**
 * Delete a user's setups whose import task was deleted, once they no longer
 * count toward the day's limit. They stay past the task only for that, and they
 * say who looked at which site. An admin's checks have no task by design and
 * are kept.
 */
export async function pruneOrphanedSiteSetups(now = new Date()): Promise<number> {
	const res = await db
		.delete(search_form_probe_runs)
		.where(
			and(
				eq(search_form_probe_runs.kind, 'site_check'),
				isNull(search_form_probe_runs.search_task_id),
				lt(search_form_probe_runs.started_at, new Date(now.getTime() - DAY_MS)),
				sql`not exists (select 1 from ${users} where ${users.id} = ${search_form_probe_runs.triggered_by_user_id} and ${users.is_admin})`
			)
		);
	return res.rowCount ?? 0;
}
