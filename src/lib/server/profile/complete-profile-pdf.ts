/**
 * The complete profile as a PDF: its page, printed the way every document is.
 *
 * Printing takes a browser and several seconds, so the result is stored and
 * served from there (complete-profile-exports.ts), not printed per download.
 */

import { launchBrowser } from '#lib/server/browser/utils.ts';
import { pdfSettingsFor, settleForPrint } from '#lib/server/profile/generate-version-pdfs.ts';
import { printKeepingEntriesWhole } from '#lib/server/profile/page-breaks.ts';
import { authenticateRenderPage } from '#lib/server/profile/render-auth.ts';
import type { CompleteProfile } from '#lib/server/profile/complete-profile.ts';

const APP_INTERNAL_URL = 'http://localhost:5173';

/** Print the complete profile page as its owner sees it. */
export async function completeProfilePdf(
	complete: Pick<CompleteProfile, 'slug' | 'userId' | 'locale'>
): Promise<Buffer> {
	const context = await launchBrowser({ headless: true, owner: complete.userId });
	try {
		const page = await context.newPage();
		await page.setViewportSize({ width: 1200, height: 1600 });
		await authenticateRenderPage(page, APP_INTERNAL_URL, complete.userId);

		const lang = complete.locale ? `?lang=${encodeURIComponent(complete.locale)}` : '';
		const route = `/p/${encodeURIComponent(complete.slug)}/complete${lang}`;
		const response = await page.goto(`${APP_INTERNAL_URL}${route}`, {
			waitUntil: 'networkidle',
			timeout: 30000
		});
		// An error page prints as well as any other, over the last good file.
		if (!response?.ok()) {
			throw new Error(`Complete profile page answered ${response?.status() ?? 'nothing'}`);
		}
		await settleForPrint(page);

		// The default renderer's margins: this page is the plain layout too.
		return await printKeepingEntriesWhole(page, pdfSettingsFor(null));
	} finally {
		await context.close();
	}
}
