import type { PageServerLoad } from './$types';
import { redirect } from '@sveltejs/kit';
import { and, desc, eq, isNull } from 'drizzle-orm';
import { dbDirect as db } from '#lib/server/db/index.ts';
import { profiles, profile_versions, profile_translations } from '#lib/server/db/schema.ts';
import { getResumeTemplatesForProfile } from '#lib/server/profile/resume-templates.ts';
import { BASE_LOCALE, LOCALES } from '#lib/resume-translations.ts';
import {
	askedChoice,
	parseRemembered,
	pickPreview,
	previewDocumentUrl,
	PREVIEW_COOKIE
} from '#lib/cv-preview.ts';

/**
 * The CV preview: one of the profile's documents, framed, reloaded whenever
 * what it prints changes. Opened from the profile editor's tab bar, so a change
 * made there can be seen at once. See `#lib/cv-preview.ts` for what it picks.
 */
export const load: PageServerLoad = async ({ parent, url, cookies }) => {
	const { selectedProfile } = await parent();
	if (!selectedProfile) redirect(302, '/home');

	const [profile, versions, templates, translatedLocaleRows] = await Promise.all([
		db.query.profiles.findFirst({
			where: eq(profiles.id, selectedProfile.id),
			columns: {
				slug: true,
				public_resume_version_id: true,
				public_cv_version_id: true,
				base_resume_version_id: true,
				base_cv_version_id: true
			}
		}),
		db.query.profile_versions.findMany({
			// Library only, as on Resumes & CVs: an application's own version is
			// previewed on that application's page.
			where: and(
				eq(profile_versions.profile_id, selectedProfile.id),
				isNull(profile_versions.application_id)
			),
			columns: { id: true, slug: true, name: true },
			orderBy: desc(profile_versions.date_created)
		}),
		getResumeTemplatesForProfile(selectedProfile.id),
		db
			.selectDistinct({ locale: profile_translations.locale })
			.from(profile_translations)
			.where(eq(profile_translations.profile_id, selectedProfile.id))
	]);

	if (!profile?.slug) redirect(302, '/profile/share');

	const translated = new Set(translatedLocaleRows.map((r) => r.locale));
	const locales = LOCALES.filter((l) => l.code === BASE_LOCALE || translated.has(l.code));
	const withSlug = versions.filter((v): v is typeof v & { slug: string } => !!v.slug);
	const slugOf = (id: number | null) => withSlug.find((v) => v.id === id)?.slug ?? null;

	const choice = pickPreview(
		askedChoice(url.searchParams),
		parseRemembered(cookies.get(PREVIEW_COOKIE)),
		{
			versions: withSlug.map((v) => v.slug),
			// The public one is what others see; with none, the one tailoring
			// starts from is the next best guess at the version that matters.
			publicResumeVersion: slugOf(
				profile.public_resume_version_id ?? profile.base_resume_version_id
			),
			publicCvVersion: slugOf(profile.public_cv_version_id ?? profile.base_cv_version_id),
			templates: templates.map((t) => t.slug),
			locales: locales.map((l) => l.code)
		}
	);

	// Remembered only once the user has picked something: opening the preview
	// should not pin today's default over a public version changed tomorrow.
	if (url.searchParams.size > 0) {
		cookies.set(PREVIEW_COOKIE, JSON.stringify(choice), {
			path: '/profile/preview',
			httpOnly: true,
			sameSite: 'lax',
			secure: url.protocol === 'https:',
			maxAge: 60 * 60 * 24 * 365
		});
	}

	return {
		choice,
		documentUrl: previewDocumentUrl(profile.slug, choice),
		versions: withSlug.map((v) => ({
			slug: v.slug,
			name: v.name || v.slug,
			publicResume: v.id === profile.public_resume_version_id,
			publicCv: v.id === profile.public_cv_version_id
		})),
		templates: templates.map((t) => ({ slug: t.slug, name: t.name })),
		locales: locales.map((l) => ({ code: l.code, label: l.label }))
	};
};
