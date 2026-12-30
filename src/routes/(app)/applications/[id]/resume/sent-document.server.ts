/**
 * The document going out with this application: its template, its language and its PDF.
 */
import { dbDirect as db } from '#lib/server/db/index.ts';
import { and, eq } from 'drizzle-orm';
import { applications, profile_translations } from '#lib/server/db/schema.ts';
import { DEFAULT_TEMPLATE_ID, templateForStorage } from '#lib/resume-templates.ts';
import { getResumeTemplatesForProfile } from '#lib/server/profile/resume-templates.ts';
import { BASE_LOCALE, isKnownLocale } from '#lib/resume-translations.ts';
import { generateVersionPdfs } from '#lib/server/profile/generate-version-pdfs.ts';
import { printAgain } from '#lib/server/profile/print-again.ts';
import { removeStoredPdfs, storedPdfs } from '#lib/server/profile/stored-version-pdfs.ts';
import type { LeakHit } from '#lib/resume-anonymity.ts';
import { checkStoredPdf } from '#lib/server/profile/anonymity-check.ts';

/** How the document going to this job is presented: which template, which language. */
interface SentAs {
	/** Template slug in storage form — null is the built-in default. */
	template: string | null;
	/** Locale code — null is the base English. */
	locale: string | null;
}

/** What the application records about presentation, in storage form. */
async function sentAs(profileId: number, appId: number): Promise<SentAs> {
	const row = await db.query.applications.findFirst({
		where: and(eq(applications.id, appId), eq(applications.profile_id, profileId)),
		columns: { cv_template_sent: true, cv_locale_sent: true }
	});
	return { template: row?.cv_template_sent ?? null, locale: row?.cv_locale_sent ?? null };
}

/**
 * What the PDF this application records it is sending still says about who
 * the applicant is, read from the stored file itself (anonymity-check.ts).
 *
 * Only for an application read without names, and null when there is no file
 * to read. A check that fails says nothing rather than taking the page down
 * with it: the card then shows no verdict, which is not a clean one.
 */
export async function recordedPdfLeaks(
	profileId: number,
	app:
		| {
				anonymous?: boolean | null;
				cv_type_sent?: string | null;
				cv_version_sent?: string | null;
				cv_template_sent?: string | null;
				cv_locale_sent?: string | null;
		  }
		| null
		| undefined
): Promise<LeakHit[] | null> {
	if (!app?.anonymous || !app.cv_version_sent) return null;
	try {
		return await checkStoredPdf(profileId, {
			type: app.cv_type_sent === 'cv' ? 'cv' : 'resume',
			version: app.cv_version_sent,
			template: app.cv_template_sent ?? null,
			locale: app.cv_locale_sent ?? null
		});
	} catch (err) {
		console.error('[anonymity-check] could not read the PDF for', app.cv_version_sent, err);
		return null;
	}
}

/**
 * Keep the tailored version's PDF in step with its decisions.
 *
 * `/p/[slug]/resume.pdf` serves a stored export and renders nothing on demand,
 * so a version nobody ever exported 404s — which is what the PDF link on this
 * page did from the day it was added. Fire-and-forget, like every other caller:
 * a failed render leaves the previous file, and the link is a convenience, not
 * the save path.
 *
 * Rendered in the template and language THIS application records, because a
 * stored export is keyed by both: refreshing the default-template English pair
 * for an application sending the branded Dutch one leaves the document it
 * actually links to untouched. Callers that just changed those columns pass the
 * new values in `as` — reading them back here would race their own update.
 */
export function refreshPdfs(
	profileId: number,
	appId: number,
	slug: string | null | undefined,
	as?: SentAs
): void {
	if (!slug) return;
	Promise.resolve(as ?? sentAs(profileId, appId))
		.then(({ template, locale }) => generateVersionPdfs(profileId, slug, template, locale))
		.catch((err) => console.error('[tailor-version] PDF refresh failed for', slug, err));
}

/**
 * After a contact detail was hidden: every PDF stored for the version is made
 * again, in the other templates and languages too. When one can't be, they all
 * go, since a file left behind would still show it.
 */
export function refreshPdfsWithout(profileId: number, appId: number, slug: string): void {
	refreshPdfs(profileId, appId, slug);
	storedPdfs(profileId, [slug])
		.then(async (stored) => {
			if (!(await printAgain(profileId, stored))) await removeStoredPdfs(profileId, [slug]);
		})
		.catch((err) => console.error('[tailor-version] PDFs not made again for', slug, err));
}

/**
 * Read a template + language choice off a submitted form, in storage form.
 *
 * Validated against what this profile actually has: a template slug that isn't
 * one of its own, or a locale it has no translations for, falls back to the
 * built-in default rather than being recorded — the record has to name a
 * document that can be produced.
 */
export async function readSentAs(profileId: number, formData: FormData): Promise<SentAs> {
	const rawTemplate = ((formData.get('template') as string) || DEFAULT_TEMPLATE_ID).trim();
	const templates =
		rawTemplate && rawTemplate !== DEFAULT_TEMPLATE_ID
			? await getResumeTemplatesForProfile(profileId)
			: [];
	const template = templates.some((t) => t.slug === rawTemplate)
		? templateForStorage(rawTemplate)
		: null;

	const rawLocale = ((formData.get('locale') as string) || '').trim();
	let locale: string | null = null;
	if (isKnownLocale(rawLocale) && rawLocale !== BASE_LOCALE) {
		const translated = await db
			.selectDistinct({ locale: profile_translations.locale })
			.from(profile_translations)
			.where(eq(profile_translations.profile_id, profileId));
		locale = translated.some((r) => r.locale === rawLocale) ? rawLocale : null;
	}

	return { template, locale };
}
