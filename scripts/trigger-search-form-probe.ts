#!/usr/bin/env node
/**
 * Dev-only: trigger a platform-discovery run without going through the admin
 * API. Mirrors POST /api/admin/search-form-probe. Reuses the device
 * of the most recent run on this platform, which has to be signed in there.
 *
 * Usage (from cloud/):
 *   npm run trigger-search-form-probe -- <platform-id>
 *   npm run trigger-search-form-probe -- <platform-id> --device <api-key-id>
 *   npm run trigger-search-form-probe -- <platform-id> --check    # only read the page
 *
 * Skips ownership and credit checks — do not expose this on a public host.
 */

import { desc, eq } from 'drizzle-orm';
import { dbDirect as db } from '#lib/server/db/index.ts';
import { api_keys, job_platforms, search_form_probe_runs } from '#lib/server/db/schema.ts';
import { addSearchFormProbeJob } from '#lib/server/queue/search-form-probe-queue.ts';

function parseFlag(name: string): string | null {
	const idx = process.argv.indexOf(`--${name}`);
	if (idx === -1 || idx + 1 >= process.argv.length) return null;
	return process.argv[idx + 1];
}

async function main() {
	const platformArg = process.argv[2];
	const platformId = platformArg ? parseInt(platformArg, 10) : NaN;
	if (!Number.isFinite(platformId)) {
		console.error(
			'Usage: npm run trigger-search-form-probe -- <platform-id> [--device <api-key-id>]'
		);
		process.exit(1);
	}

	const platform = await db.query.job_platforms.findFirst({
		where: eq(job_platforms.id, platformId),
		columns: { id: true, name: true, url: true }
	});
	if (!platform) {
		console.error(`Platform ${platformId} not found`);
		process.exit(1);
	}
	if (!platform.url) {
		console.error(`Platform ${platformId} has no base URL`);
		process.exit(1);
	}
	const previousRun = await db.query.search_form_probe_runs.findFirst({
		where: eq(search_form_probe_runs.platform_id, platform.id),
		orderBy: desc(search_form_probe_runs.started_at),
		columns: {
			sjsbrowser_api_key_id: true,
			triggered_by_user_id: true
		}
	});

	const deviceFlag = parseFlag('device');
	const deviceId: number | null = deviceFlag
		? parseInt(deviceFlag, 10)
		: (previousRun?.sjsbrowser_api_key_id ?? null);
	if (deviceId !== null && !Number.isFinite(deviceId)) {
		console.error('Invalid --device value');
		process.exit(1);
	}
	let deviceLabel: string | null = null;
	// A run on a device is somebody's; without an earlier run, its owner's.
	let startedBy = previousRun?.triggered_by_user_id ?? null;
	if (deviceId !== null) {
		const dev = await db.query.api_keys.findFirst({
			where: eq(api_keys.id, deviceId),
			columns: { id: true, name: true, user_id: true }
		});
		if (!dev) {
			console.error(`Device ${deviceId} not found`);
			process.exit(1);
		}
		deviceLabel = dev.name;
		startedBy ??= dev.user_id;
	}

	const [run] = await db
		.insert(search_form_probe_runs)
		.values({
			platform_id: platform.id,
			kind: process.argv.includes('--check') ? 'site_check' : 'form_test',
			target_url: platform.url,
			status: 'queued',
			triggered_by_user_id: startedBy,
			sjsbrowser_api_key_id: deviceId
		})
		.returning();

	const job = await addSearchFormProbeJob({
		discoveryRunId: run.id,
		targetUrl: platform.url,
		triggeredByUserId: startedBy ?? 'trigger-discover'
	});

	await db
		.update(search_form_probe_runs)
		.set({ bullmq_job_id: job.id ?? null })
		.where(eq(search_form_probe_runs.id, run.id));

	console.log(
		`Queued discovery run ${run.id} for platform ${platform.id} (${platform.name})\n` +
			`  device:     ${deviceLabel ? `#${deviceId} (${deviceLabel})` : '(none — local browser)'}\n` +
			`  bullmq job: ${job.id ?? '(unknown)'}\n` +
			`  watch logs: SELECT * FROM search_form_probe_logs WHERE discovery_run_id = ${run.id} ORDER BY id;`
	);
	process.exit(0);
}

main().catch((err) => {
	console.error('trigger-discover failed:', err);
	process.exit(1);
});
