/**
 * Making a version's stored PDFs again. Apart from stored-version-pdfs.ts,
 * which plain writes import and which needs no browser.
 */
import { generateVersionPdfs } from '#lib/server/profile/generate-version-pdfs.ts';
import type { StoredPdfs } from '#lib/server/profile/stored-version-pdfs.ts';

/**
 * Render these again, one at a time. One that fails is logged and the rest
 * still get their turn. True when none failed.
 */
export async function printAgain(profileId: number, pdfs: StoredPdfs[]): Promise<boolean> {
	let allMade = true;
	for (const { slug, template, locale } of pdfs) {
		try {
			await generateVersionPdfs(profileId, slug, template, locale);
		} catch (err) {
			allMade = false;
			console.error('[print-again] PDF render failed for', slug, template, locale, err);
		}
	}
	return allMade;
}
