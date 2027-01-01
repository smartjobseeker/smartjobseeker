/**
 * Reports of public posts, and what an admin does about them.
 *
 * Notice and action, as the EU Digital Services Act asks of a host of user
 * content: anyone can report a public post from the link under it, the report
 * lands in an admin queue (/admin/post-reports), and an admin can take the
 * post down with a reason the owner sees, or dismiss the report. A post taken
 * down is `unpublished` with `takedown_reason` set; the owner can edit it and
 * publish it again, which clears the reason (posts.ts, publishPost).
 */

import { and, desc, eq, isNull } from 'drizzle-orm';
import { dbDirect as db } from '#lib/server/db/index.ts';
import { post_reports, posts, profiles } from '#lib/server/db/schema.ts';

export const REPORT_REASON_MAX = 2000;

export class ReportError extends Error {}

/** What somebody filled in on a report form, checked. Throws a `ReportError`. */
export function readReport(input: { reason: unknown; email?: unknown }): {
	reason: string;
	email: string | null;
} {
	const reason = String(input.reason ?? '').trim();
	if (reason.length < 5) throw new ReportError('Say briefly what is wrong.');
	if (reason.length > REPORT_REASON_MAX) {
		throw new ReportError(`Keep it under ${REPORT_REASON_MAX} characters.`);
	}
	const email = String(input.email ?? '').trim() || null;
	if (email && (email.length > 255 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email))) {
		throw new ReportError('That email address does not look right. Leave it empty if you prefer.');
	}
	return { reason, email };
}

/** File a report against a published post. */
export async function fileReport(input: {
	postId: number;
	reason: string;
	email?: string | null;
}): Promise<void> {
	const { reason, email } = readReport(input);
	await db.insert(post_reports).values({ post_id: input.postId, reason, reporter_email: email });
}

/** The reports an admin has not acted on, with the post and whose it is. */
export async function listOpenReports() {
	return db
		.select({
			id: post_reports.id,
			reason: post_reports.reason,
			reporterEmail: post_reports.reporter_email,
			dateCreated: post_reports.date_created,
			postId: posts.id,
			postTitle: posts.title,
			postSlug: posts.slug,
			postStatus: posts.status,
			profileId: profiles.id,
			profileSlug: profiles.slug,
			profileName: profiles.name
		})
		.from(post_reports)
		.innerJoin(posts, eq(posts.id, post_reports.post_id))
		.innerJoin(profiles, eq(profiles.id, posts.profile_id))
		.where(isNull(post_reports.resolved_at))
		.orderBy(desc(post_reports.date_created));
}

/**
 * Act on a report. `unpublish` takes the post down with `reason`, which the
 * owner is shown, and closes every open report on that post; `dismiss`
 * closes this one report and leaves the post as it is.
 */
export async function resolveReport(input: {
	reportId: number;
	adminUserId: string;
	action: 'unpublish' | 'dismiss';
	reason?: string | null;
}): Promise<void> {
	const report = await db.query.post_reports.findFirst({
		where: eq(post_reports.id, input.reportId)
	});
	if (!report) throw new ReportError('Report not found.');
	const now = new Date();

	if (input.action === 'dismiss') {
		await db
			.update(post_reports)
			.set({ resolved_at: now, resolved_by: input.adminUserId, resolution: 'dismissed' })
			.where(eq(post_reports.id, input.reportId));
		return;
	}

	const reason = input.reason?.trim();
	if (!reason) throw new ReportError('Give the owner a reason: they see it on the post.');
	await db.transaction(async (tx) => {
		await tx
			.update(posts)
			.set({ status: 'unpublished', takedown_reason: reason, takedown_at: now, date_updated: now })
			.where(eq(posts.id, report.post_id));
		await tx
			.update(post_reports)
			.set({ resolved_at: now, resolved_by: input.adminUserId, resolution: 'unpublished' })
			.where(and(eq(post_reports.post_id, report.post_id), isNull(post_reports.resolved_at)));
	});
}
