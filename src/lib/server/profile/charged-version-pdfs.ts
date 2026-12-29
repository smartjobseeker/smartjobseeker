/**
 * A version's PDFs, made for an account that pays a credit for them.
 *
 * The credit is charged once both files are stored. It used to go first, so a
 * render that failed (a browser that would not start, a page that timed out)
 * cost the same as one that worked, and trying again cost another.
 *
 * Callers check the balance first, before anything runs: `requireCredits` where
 * the PDFs are what was asked for, `pdfsUnpaid` where they come with a save.
 */
import { chargeCredits, getBalance, outOfCreditsMessage } from '#lib/server/billing/credits.ts';
import { generateVersionPdfs } from '#lib/server/profile/generate-version-pdfs.ts';

/**
 * Why a save's PDFs cannot be made, in words for the page, or null when there
 * is a credit for them. Not `requireCredits`, which answers with an error page:
 * the version is saved by then, and an error says that it is not.
 */
export async function pdfsUnpaid(userId: string): Promise<string | null> {
	const balance = await getBalance(userId);
	return balance.available < 1 ? outOfCreditsMessage(balance) : null;
}

/**
 * Prints a credit was charged for. Asking again while a print waits for a
 * browser gets that same print back (generate-version-pdfs.ts), and it is paid
 * for once: by whoever asked for it first.
 */
const paidFor = new WeakSet<Promise<boolean>>();

/** True once the files are made, false when there is no page to print; throws when it fails. */
export async function generateChargedVersionPdfs(
	userId: string,
	...version: Parameters<typeof generateVersionPdfs>
): Promise<boolean> {
	const print = generateVersionPdfs(...version);
	const joined = paidFor.has(print);
	paidFor.add(print);
	if (!(await print)) return false;
	if (joined) return true;
	try {
		await chargeCredits(userId, 1, 'pdf_export', 'PDF export');
	} catch (err) {
		// The files are there: that the charge did not go through is ours to know.
		console.error('[charged-version-pdfs] PDFs made but not charged:', err);
	}
	return true;
}
