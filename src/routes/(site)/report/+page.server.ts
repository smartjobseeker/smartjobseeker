/**
 * Reporting a page somebody published here, for anyone who can read it. It
 * becomes a support ticket, and an admin can close the account behind the page.
 * A blog post has a form of its own (server/posts/reports.ts).
 */
import { fail } from '@sveltejs/kit';
import type { Actions, PageServerLoad } from './$types';
import {
	pageReportsRateLimiter,
	pageReportRateLimiter,
	reportedProfileRateLimiter,
	sameReportRateLimiter
} from '#lib/server/middleware/rate-limit.ts';
import { getProfileForPublicPage } from '#lib/server/profile/default.ts';
import { addressNetwork, clientAddress } from '#lib/server/net/forwarded-address.ts';
import { readReport, ReportError } from '#lib/server/posts/reports.ts';
import { notifySupportTeam } from '#lib/server/support/notify.ts';
import { openPageReport } from '#lib/server/support/tickets.ts';

/**
 * The path of a published page, or null for anything else. No dot and no `%`: an
 * admin opens it, and `/p/../admin` is another page. A longer one than we keep is
 * cut to the profile's own page: whoever makes a page chooses how long its address is.
 */
function publicPath(value: unknown): string | null {
	const path = String(value ?? '');
	if (path.length > 2_000 || !/^\/p(\/[\w-]+)+$/.test(path)) return null;
	return path.length <= 300 ? path : path.split('/').slice(0, 3).join('/');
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

		const visitor = addressNetwork(clientAddress(event) ?? 'unknown');
		if (!(await pageReportRateLimiter.consumeKey(visitor))) {
			return fail(429, { error: 'Too many reports from here. Please try again later.' });
		}
		// One page takes no more than its own share of the day's number, and one
		// visitor no more than one of that.
		const slug = path.split('/')[2];
		if (!(await sameReportRateLimiter.consumeKey(`${visitor} ${slug}`))) {
			return fail(429, { error: 'This page was reported from here today already.' });
		}
		if (!(await reportedProfileRateLimiter.consumeKey(slug))) {
			return fail(429, {
				error: 'This page was reported many times today, so we are looking at it already.'
			});
		}
		// After the limits, and answered as any other: whether an address is taken
		// tells that somebody has a profile under it, a draft included (SEC-127).
		if (!(await getProfileForPublicPage(slug))) return { reported: true };
		if (!(await pageReportsRateLimiter.consumeKey('all'))) {
			return fail(429, { error: 'Too many reports for now. Please try again later.' });
		}

		await notifySupportTeam(await openPageReport({ path, ...report }), 'new', 'report');
		return { reported: true };
	}
};
