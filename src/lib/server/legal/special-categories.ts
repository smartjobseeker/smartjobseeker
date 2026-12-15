/**
 * Explicit consent for special categories of data (GDPR Art. 9(2)(a)).
 *
 * A CV can show someone's health, beliefs, union membership or background
 * without anyone asking for it: a works council seat, a year out after an
 * illness, a church choir. Art. 9 forbids processing that without one of its
 * exceptions, and the one that fits is the person's explicit consent. So the
 * doors a CV or a document comes in through ask for a yes before the first
 * upload: creating a profile from a CV, importing one to compare, and the
 * documents attached to a role or a project (DPIA risk 1, decided 2026-12-15).
 *
 * The wording and its version are the operator's, in `meta.json`
 * (`texts.ts`). An instance without them asks for nothing, like the terms.
 *
 * Nothing is stored on `users`: the acceptance log already has every field,
 * and the latest row for this document says where an account stands. Taking
 * it back is a row of its own (`detail.withdrawn`), so the log keeps both.
 * A new version asks again.
 *
 * Not covered, on purpose: text a user types, and files attached to an
 * application's timeline (mostly mails from recruiters). The privacy policy
 * says not to put in what one does not want processed.
 */

import { and, desc, eq } from 'drizzle-orm';
import { db } from '#lib/server/db/index.ts';
import { legal_acceptances } from '#lib/server/db/schema.ts';
import { recordLegalAcceptance } from './record';
import { readLegalMeta } from './texts';

/** The form field an upload sends; its value is the version shown. */
export const SPECIAL_CATEGORIES_FIELD = 'special_categories_consent';

export const SPECIAL_CATEGORIES_REFUSAL =
	'Please tick the box about sensitive details in your documents before uploading. ' +
	'If you already did, reload the page: its wording has changed since it loaded.';

export const SPECIAL_CATEGORIES_IMPERSONATING =
	'An admin cannot agree to this for the account, so nothing can be uploaded while it is open as its user.';

export type SpecialCategoriesConsent = { version: string; text: string };

/** The consent this instance asks for, or null when it asks for none. */
export function specialCategoriesConsent(): SpecialCategoriesConsent | null {
	return readLegalMeta()?.specialCategories ?? null;
}

/** The account's latest row on this consent, any version, or none. */
async function latestRow(
	userId: string
): Promise<{ version: string; withdrawn: boolean; at: Date } | null> {
	const [latest] = await db
		.select({
			version: legal_acceptances.version,
			detail: legal_acceptances.detail,
			at: legal_acceptances.accepted_at
		})
		.from(legal_acceptances)
		.where(
			and(
				eq(legal_acceptances.user_id, userId),
				eq(legal_acceptances.document, 'special_categories')
			)
		)
		.orderBy(desc(legal_acceptances.accepted_at), desc(legal_acceptances.id))
		.limit(1);
	if (!latest) return null;
	const withdrawn = !!(latest.detail as { withdrawn?: boolean } | null)?.withdrawn;
	return { version: latest.version, withdrawn, at: latest.at };
}

/** Whether the account's latest word on the current version is yes. */
export async function hasSpecialCategoriesConsent(
	userId: string,
	version: string
): Promise<boolean> {
	const latest = await latestRow(userId);
	return !!latest && latest.version === version && !latest.withdrawn;
}

/**
 * Where an account stands, for Settings: the wording, and when it agreed to
 * this version, or null when it has not (or took it back). Null overall
 * when this instance asks for nothing.
 */
export async function specialCategoriesStatus(
	userId: string
): Promise<(SpecialCategoriesConsent & { givenAt: Date | null; withdrawn: boolean }) | null> {
	const consent = specialCategoriesConsent();
	if (!consent) return null;
	const latest = await latestRow(userId);
	const given = !!latest && latest.version === consent.version && !latest.withdrawn;
	return { ...consent, givenAt: given ? latest!.at : null, withdrawn: !!latest?.withdrawn };
}

/**
 * What the app pages show beside an upload: the wording to agree to, or null
 * when there is nothing to ask (no consent on this instance, or given).
 */
export async function specialCategoriesToAsk(
	userId: string
): Promise<SpecialCategoriesConsent | null> {
	const consent = specialCategoriesConsent();
	if (!consent) return null;
	return (await hasSpecialCategoriesConsent(userId, consent.version)) ? null : consent;
}

/**
 * The check an upload door makes before it reads the file. Null lets it
 * through; a string is the refusal to show.
 *
 * Given before, or ticked now on the version this instance asks for: through,
 * and a tick is recorded. An admin with the account open is refused unless
 * the account holder agreed already: their tick is not that person's consent.
 */
export async function checkSpecialCategoriesConsent(
	userId: string,
	impersonating: boolean,
	formData: FormData
): Promise<string | null> {
	const consent = specialCategoriesConsent();
	if (!consent) return null;
	if (await hasSpecialCategoriesConsent(userId, consent.version)) return null;
	if (impersonating) return SPECIAL_CATEGORIES_IMPERSONATING;
	if (formData.get(SPECIAL_CATEGORIES_FIELD) !== consent.version) {
		return SPECIAL_CATEGORIES_REFUSAL;
	}
	await recordLegalAcceptance(userId, 'special_categories', consent.version);
	return null;
}

/** A yes given from Settings rather than beside an upload. */
export async function giveSpecialCategoriesConsent(userId: string): Promise<void> {
	const consent = specialCategoriesConsent();
	if (!consent) return;
	if (await hasSpecialCategoriesConsent(userId, consent.version)) return;
	await recordLegalAcceptance(userId, 'special_categories', consent.version);
}

/**
 * Taking it back. Uploads ask again from then on. What is stored stays until
 * the user deletes it: nothing can tell which documents hold such details,
 * and Settings says so.
 */
export async function withdrawSpecialCategoriesConsent(userId: string): Promise<void> {
	const consent = specialCategoriesConsent();
	if (!consent) return;
	if (!(await hasSpecialCategoriesConsent(userId, consent.version))) return;
	await recordLegalAcceptance(userId, 'special_categories', consent.version, { withdrawn: true });
}
