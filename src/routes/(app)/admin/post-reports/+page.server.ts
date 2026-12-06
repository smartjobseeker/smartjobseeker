/**
 * Reports of public blog posts, waiting for an admin.
 *
 * The action half of notice and action (server/posts/reports.ts): take a post
 * down with a reason its owner will read, or dismiss the report. Each action
 * checks for an admin itself, because a layout's guard does not run before a
 * form action.
 */

import type { Actions, PageServerLoad } from './$types';
import { fail } from '@sveltejs/kit';
import { requireAdmin, adminActions, adminLoad } from '#lib/server/auth/guards.ts';
import { listOpenReports, ReportError, resolveReport } from '#lib/server/posts/reports.ts';

export const load: PageServerLoad = adminLoad(async (event) => {
	requireAdmin(event);
	return { reports: await listOpenReports() };
});

async function act(event: Parameters<Actions[string]>[0], action: 'unpublish' | 'dismiss') {
	const admin = requireAdmin(event);
	const form = await event.request.formData();
	const reportId = parseInt(String(form.get('report_id') ?? ''), 10);
	if (!Number.isInteger(reportId)) return fail(400, { error: 'Bad report id.' });
	try {
		await resolveReport({
			reportId,
			adminUserId: admin.id,
			action,
			reason: String(form.get('reason') ?? '')
		});
	} catch (e) {
		if (e instanceof ReportError) return fail(400, { error: e.message, reportId });
		throw e;
	}
	return { done: action };
}

export const actions: Actions = adminActions({
	unpublish: (event) => act(event, 'unpublish'),
	dismiss: (event) => act(event, 'dismiss')
});
