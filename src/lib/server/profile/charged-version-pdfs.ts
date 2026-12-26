/**
 * A version's PDFs, made for an account that pays a credit for them.
 *
 * The credit is charged once both files are stored. It used to go first, so a
 * render that failed (a browser that would not start, a page that timed out)
 * cost the same as one that worked, and trying again cost another.
 *
 * Callers check the balance first (`requireCredits`), before anything runs.
 */
import { chargeCredits } from '#lib/server/billing/credits.ts';
import { generateVersionPdfs } from '#lib/server/profile/generate-version-pdfs.ts';

/** True once the files are made, false when there is no page to print; throws when it fails. */
export async function generateChargedVersionPdfs(
	userId: string,
	...version: Parameters<typeof generateVersionPdfs>
): Promise<boolean> {
	if (!(await generateVersionPdfs(...version))) return false;
	try {
		await chargeCredits(userId, 1, 'pdf_export', 'PDF export');
	} catch (err) {
		// The files are there: that the charge did not go through is ours to know.
		console.error('[charged-version-pdfs] PDFs made but not charged:', err);
	}
	return true;
}
