/**
 * Taking over what a site check found. On a site that others use only when an
 * admin says so: a browser that is signed in, in another country or shown a trial
 * version of the page would else change it for everybody. On a site somebody added
 * for themselves it follows the check they asked for.
 */
import { and, eq } from 'drizzle-orm';
import { proposalOf, type SiteSettings } from '#lib/job-platforms/site-check.ts';
import { dbDirect as db } from '#lib/server/db/index.ts';
import {
	job_platform_changes,
	job_platforms,
	search_form_probe_runs
} from '#lib/server/db/schema.ts';
import { isTheirsAlone } from '#lib/server/job-platforms/own-draft.ts';
import { isPublicHttpUrl } from '#lib/server/net/public-url.ts';

export type ApplyResult = { ok: true; changes: string[] } | { ok: false; error: string };

const text = (value: unknown): string | null =>
	value === null || value === undefined
		? null
		: typeof value === 'string'
			? value
			: JSON.stringify(value);

/** Works from the stored check and the row as it is now, not from what a page showed. */
export async function applySiteCheck(
	platformId: number,
	runId: number,
	userId: string,
	/** Set for an admin's yes. Without it the site has to be this account's alone. */
	{ asAdmin }: { asAdmin: boolean }
): Promise<ApplyResult> {
	return db.transaction(async (tx): Promise<ApplyResult> => {
		const [run] = await tx
			.select({ status: search_form_probe_runs.status, findings: search_form_probe_runs.findings })
			.from(search_form_probe_runs)
			.where(
				and(
					eq(search_form_probe_runs.id, runId),
					eq(search_form_probe_runs.platform_id, platformId)
				)
			);
		const check = run?.status === 'success' ? run.findings.site_check : undefined;
		if (!check) return { ok: false, error: 'There is no finished check with that number.' };

		const [row] = await tx
			.select({
				sign_in_first: job_platforms.sign_in_first,
				login_page_url: job_platforms.login_page_url,
				unsupported_filters: job_platforms.unsupported_filters
			})
			.from(job_platforms)
			.where(eq(job_platforms.id, platformId))
			.for('update');
		// Asked with the row held, since an admin may publish it meanwhile.
		if (!row || (!asAdmin && !(await isTheirsAlone(platformId, userId, tx)))) {
			return { ok: false, error: 'This site is not yours alone to change.' };
		}
		const now: SiteSettings = { ...row, unsupported_filters: row.unsupported_filters ?? {} };
		const { settings, changes } = proposalOf(check, now);
		if (settings && settings.login_page_url !== now.login_page_url) {
			if (!isPublicHttpUrl(settings.login_page_url) || settings.login_page_url!.length > 255) {
				return { ok: false, error: 'The sign-in page it found is not an address we can use.' };
			}
		}

		if (settings) {
			const filtersChanged =
				JSON.stringify(settings.unsupported_filters) !== JSON.stringify(now.unsupported_filters);
			await tx
				.update(job_platforms)
				.set({
					...settings,
					date_updated: new Date(),
					...(filtersChanged ? { unsupported_filters_at: new Date() } : {})
				})
				.where(eq(job_platforms.id, platformId));
			const before: Record<string, unknown> = {
				sign_in_first: now.sign_in_first,
				login_page_url: now.login_page_url
			};
			const after: Record<string, unknown> = {
				sign_in_first: settings.sign_in_first,
				login_page_url: settings.login_page_url
			};
			for (const [name, list] of Object.entries(now.unsupported_filters)) {
				before[`unsupported_filters.${name}`] = list;
			}
			for (const [name, list] of Object.entries(settings.unsupported_filters)) {
				after[`unsupported_filters.${name}`] = list;
			}
			for (const field of new Set([...Object.keys(before), ...Object.keys(after)])) {
				const [old_value, new_value] = [text(before[field]), text(after[field])];
				if (old_value === new_value) continue;
				await tx.insert(job_platform_changes).values({
					platform_id: platformId,
					field,
					old_value,
					new_value,
					changed_by_user_id: userId
				});
			}
		}
		await tx
			.update(search_form_probe_runs)
			.set({ applied_at: new Date() })
			.where(eq(search_form_probe_runs.id, runId));
		return { ok: true, changes };
	});
}
