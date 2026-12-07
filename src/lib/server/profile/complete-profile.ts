/**
 * The complete profile for the routes that serve it: the page, its PDF and its
 * Word file (#lib/complete-profile.ts says what the document is).
 *
 * Owner only, and nothing else. Every other document route also answers a
 * share link or the published version, and each of those names a version that
 * decides what the reader sees. This document has no version: it prints the
 * rows the applicant kept off every document too, so no token or public
 * setting can reach it. A visitor gets the same 404 as for a slug that does
 * not exist.
 */

import { error } from '@sveltejs/kit';
import { completeProfileDocument, type CompleteDocument } from '#lib/complete-profile.ts';
import { BASE_LOCALE, isKnownLocale } from '#lib/resume-translations.ts';
import { getProfileForPublicPage } from '#lib/server/profile/default.ts';
import { applyTranslations, loadTranslator } from '#lib/server/profile/translations.ts';

export interface CompleteProfile {
	profileId: number;
	slug: string;
	userId: string;
	document: CompleteDocument;
	/** The document's language, null for the base one. */
	locale: string | null;
}

/** The complete profile at `slug` for `userId`, in `lang`; 404 unless they own it. */
export async function loadCompleteProfile(
	slug: string,
	userId: string | null | undefined,
	lang: string | null
): Promise<CompleteProfile> {
	const profile = await getProfileForPublicPage(slug);
	if (!profile || !userId || profile.user_id !== userId) {
		throw error(404, `Profile not found: ${slug}`);
	}

	const translator = await loadTranslator(profile.id, isKnownLocale(lang) ? lang : null);
	applyTranslations(profile, translator);
	const locale = translator.locale && translator.locale !== BASE_LOCALE ? translator.locale : null;

	return {
		profileId: profile.id,
		slug,
		userId,
		document: completeProfileDocument(profile, translator.locale),
		locale
	};
}

/** The file name a download of it goes by: "alex-morgan-complete-profile-nl.pdf". */
export function completeProfileFilename(
	complete: Pick<CompleteProfile, 'slug' | 'locale'>,
	extension: 'pdf' | 'docx'
): string {
	const safeSlug = complete.slug.replace(/[^A-Za-z0-9_-]/g, '') || 'profile';
	const suffix = complete.locale ? `-${complete.locale}` : '';
	return `${safeSlug}-complete-profile${suffix}.${extension}`;
}
