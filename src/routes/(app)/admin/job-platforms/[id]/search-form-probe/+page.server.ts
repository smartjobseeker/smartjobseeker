import { error, fail } from '@sveltejs/kit';
import type { Actions, PageServerLoad } from './$types';
import { dbDirect as db } from '#lib/server/db/index.ts';
import { desc, eq } from 'drizzle-orm';
import { job_platforms, search_form_probe_runs } from '#lib/server/db/schema.ts';
import { loadSearchFormProbeFormData } from '#lib/server/job-platforms/search-form-probe-form-data.ts';
import { applySiteCheck } from '#lib/server/job-platforms/site-check.ts';
import { adminActions, adminLoad } from '#lib/server/auth/guards.ts';

export const load: PageServerLoad = adminLoad(async ({ params, locals }) => {
	const platformId = parseInt(params.id, 10);
	if (isNaN(platformId)) error(400, 'Invalid platform id');

	const user = locals.user;
	if (!user) error(401, 'Not authenticated');

	const platform = await db.query.job_platforms.findFirst({
		where: eq(job_platforms.id, platformId),
		columns: {
			id: true,
			name: true,
			key: true,
			url: true,
			login_page_url: true,
			search_page_url: true,
			sign_in_first: true,
			unsupported_filters: true
		}
	});
	if (!platform) error(404, 'Platform not found');

	const [{ devices }, runs] = await Promise.all([
		loadSearchFormProbeFormData(user.id),
		db.query.search_form_probe_runs.findMany({
			where: eq(search_form_probe_runs.platform_id, platformId),
			orderBy: desc(search_form_probe_runs.started_at),
			limit: 50
		})
	]);

	return { platform, devices, runs };
});

export const actions: Actions = adminActions({
	/** Take over what a site check found. */
	apply_check: async ({ params, request, locals }) => {
		if (!locals.user) return fail(401, { error: 'Not authenticated' });
		const platformId = Number(params.id);
		const runId = Number((await request.formData()).get('run_id'));
		if (!Number.isInteger(platformId) || !Number.isInteger(runId)) {
			return fail(400, { error: 'Which check?' });
		}
		const result = await applySiteCheck(platformId, runId, locals.user.id, { asAdmin: true });
		return result.ok ? { saved: result.changes } : fail(400, { error: result.error });
	}
});
