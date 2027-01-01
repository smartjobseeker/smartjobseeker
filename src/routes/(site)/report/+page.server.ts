/**
 * Reporting a page somebody published here, for anyone who can read it. It goes
 * to the admin by mail, who can close the account behind the page. A blog post
 * has a form of its own, whose reports wait in a list (server/posts/reports.ts).
 */
import { fail } from '@sveltejs/kit';
import type { Actions, PageServerLoad } from './$types';
import {
	pageReportsRateLimiter,
	postReportRateLimiter
} from '#lib/server/middleware/rate-limit.ts';
import { clientAddress } from '#lib/server/net/forwarded-address.ts';
import { sendOpsNotice } from '#lib/server/ops/notify.ts';
import { readReport, ReportError } from '#lib/server/posts/reports.ts';
import { getBaseUrl } from '#lib/server/utils/export-url-builder.ts';

/** The path of a published page, or null for anything else. */
function publicPath(value: unknown): string | null {
	const path = String(value ?? '');
	return path.length <= 300 && /^\/p\/[\w~%.-]+(\/[\w~%.-]+)*$/.test(path) ? path : null;
}

export const load: PageServerLoad = async ({ url, setHeaders }) => {
	setHeaders({ 'X-Robots-Tag': 'noindex' });
	return { reportedPage: publicPath(url.searchParams.get('page')) };
};

export const actions: Actions = {
	default: async (event) => {
		const form = await event.request.formData();
		// A field people cannot see: a form filled in by a bot fills it in.
		if (String(form.get('website') ?? '').trim()) return { reported: true };

		const path = publicPath(form.get('page'));
		if (!path) return fail(400, { error: 'Open the page, and use the link at the bottom of it.' });

		let report: ReturnType<typeof readReport>;
		try {
			report = readReport({ reason: form.get('reason'), email: form.get('email') });
		} catch (e) {
			if (e instanceof ReportError) return fail(400, { error: e.message });
			throw e;
		}

		if (
			!(await postReportRateLimiter.consumeKey(clientAddress(event) ?? 'unknown')) ||
			!(await pageReportsRateLimiter.consumeKey('all'))
		) {
			return fail(429, { error: 'Too many reports for now. Please try again later.' });
		}

		await sendOpsNotice({
			subject: 'A public page was reported',
			body: `${report.reason}\n\nFrom: ${report.email ?? 'no address given'}`,
			link: { url: `${getBaseUrl().replace(/\/+$/, '')}${path}`, label: 'Open the page' }
		});
		return { reported: true };
	}
};
