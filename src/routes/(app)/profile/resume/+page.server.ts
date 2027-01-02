import type { Actions, PageServerLoad } from './$types';
import { fail, redirect } from '@sveltejs/kit';
import { dbDirect as db, inDirectTransaction } from '#lib/server/db/index.ts';
import {
	profiles,
	profile_versions,
	profile_version_extensions,
	profile_exports,
	profile_translations
} from '#lib/server/db/schema.ts';
import { eq, and, asc, inArray, isNull } from 'drizzle-orm';
import { getSelectedProfileId } from '../utils';
import { generateVersionPdfs } from '#lib/server/profile/generate-version-pdfs.ts';
import { pdfLimit } from '#lib/server/middleware/rate-limit.ts';
import { DEFAULT_TEMPLATE_ID, templateForStorage } from '#lib/resume-templates.ts';
import { getResumeTemplatesForProfile } from '#lib/server/profile/resume-templates.ts';
import { BASE_LOCALE, isKnownLocale, LOCALES } from '#lib/resume-translations.ts';
import { holdVersions } from '#lib/server/profile/anonymity.ts';
import { removeNamedPdfs } from '#lib/server/profile/stored-version-pdfs.ts';
import { createVersion, VersionError } from '#lib/server/profile/versions.ts';
import {
	filesOutOfDate,
	lastPrintedChange,
	pdfsOutOfDate,
	type VersionStamp
} from '#lib/server/profile/pdf-freshness.ts';
import { loadCompleteProfile } from '#lib/server/profile/complete-profile.ts';
import {
	COMPLETE_EXPORT_TYPE,
	generateCompleteProfileExports
} from '#lib/server/profile/complete-profile-exports.ts';

export const load: PageServerLoad = async ({ parent, url }) => {
	const layoutData = await parent();

	if (!layoutData.selectedProfile) {
		redirect(302, '/home');
	}

	const [profile, versions, profileExports, templates, translatedLocaleRows] = await Promise.all([
		db.query.profiles.findFirst({
			where: eq(profiles.id, layoutData.selectedProfile.id),
			columns: {
				public_resume_version_id: true,
				public_cv_version_id: true,
				base_resume_version_id: true,
				base_cv_version_id: true,
				printed_updated: true
			}
		}),
		db.query.profile_versions.findMany({
			// Library only. A version owned by an application is that application's
			// working copy, and belongs on its page rather than in the list the
			// applicant curates by hand.
			where: and(
				eq(profile_versions.profile_id, layoutData.selectedProfile.id),
				isNull(profile_versions.application_id)
			),
			with: {
				extension_links: {
					columns: {
						extended_id: true
					}
				}
			},
			orderBy: asc(profile_versions.name)
		}),
		db.query.profile_exports.findMany({
			where: and(
				eq(profile_exports.profile_id, layoutData.selectedProfile.id),
				eq(profile_exports.status, 'published'),
				inArray(profile_exports.export_type, ['resume', 'cv', COMPLETE_EXPORT_TYPE])
			),
			columns: {
				description: true,
				export_type: true,
				export_format: true,
				file_type: true,
				template: true,
				locale: true,
				date_created: true
			}
		}),
		getResumeTemplatesForProfile(layoutData.selectedProfile.id),
		db
			.selectDistinct({ locale: profile_translations.locale })
			.from(profile_translations)
			.where(eq(profile_translations.profile_id, layoutData.selectedProfile.id))
	]);

	// The selected template is a page-level lens from ?template=; fall back to the
	// built-in default when the slug isn't one of this profile's templates.
	const rawTemplate = url.searchParams.get('template') ?? DEFAULT_TEMPLATE_ID;
	const selectedTemplate = templates.some((t) => t.slug === rawTemplate)
		? rawTemplate
		: DEFAULT_TEMPLATE_ID;
	const templateFilter = templateForStorage(selectedTemplate);

	// Language is a page-level lens from ?lang=. Only offer English plus locales
	// the profile actually has translations for.
	const translated = new Set(translatedLocaleRows.map((r) => r.locale));
	const availableLocales = LOCALES.filter((l) => l.code === BASE_LOCALE || translated.has(l.code));
	const rawLang = url.searchParams.get('lang');
	const selectedLocale =
		isKnownLocale(rawLang) && availableLocales.some((l) => l.code === rawLang)
			? rawLang
			: BASE_LOCALE;
	const localeFilter = selectedLocale === BASE_LOCALE ? null : selectedLocale;

	const publicResumeVersionId = profile?.public_resume_version_id ?? null;
	const publicCvVersionId = profile?.public_cv_version_id ?? null;
	const baseResumeVersionId = profile?.base_resume_version_id ?? null;
	const baseCvVersionId = profile?.base_cv_version_id ?? null;

	// A stored export belongs to this version+template+locale when its
	// export_format is the version slug (new format) or its description mentions
	// "(slug)" (legacy), and its template/locale columns match the selected lens
	// (null = default template / base English).
	const matchesVersionTemplate = (
		e: {
			export_format: string | null;
			description: string | null;
			template: string | null;
			locale: string | null;
		},
		slug: string | null
	) =>
		(e.template ?? null) === templateFilter &&
		(e.locale ?? null) === localeFilter &&
		(e.export_format === slug || (!!slug && !!e.description?.includes(`(${slug})`)));

	const stamps = new Map<number, VersionStamp>(
		versions.map((v) => [
			v.id,
			{
				id: v.id,
				date_updated: v.date_updated,
				extendsIds:
					v.extension_links?.map((e) => e.extended_id).filter((id): id is number => id !== null) ??
					[]
			}
		])
	);
	const printedUpdated = profile?.printed_updated ?? null;

	// The complete profile's stored files in the selected language: they belong
	// to no version and no template (complete-profile-exports.ts).
	const completeMadeAt = (fileType: 'pdf' | 'docx'): Date | null => {
		let latest: Date | null = null;
		for (const e of profileExports) {
			if (e.export_type !== COMPLETE_EXPORT_TYPE || e.file_type !== fileType) continue;
			if ((e.locale ?? null) !== localeFilter) continue;
			const made = e.date_created ?? new Date(0);
			if (!latest || made > latest) latest = made;
		}
		return latest;
	};
	const completePdfAt = completeMadeAt('pdf');
	const completeDocxAt = completeMadeAt('docx');
	const completeExports = {
		stored: completePdfAt !== null && completeDocxAt !== null,
		outOfDate: filesOutOfDate([completePdfAt, completeDocxAt], printedUpdated)
	};

	// The newest stored PDF of one kind for a version in the selected lens; null
	// when there is none.
	const latestPdf = (type: 'resume' | 'cv', slug: string | null): Date | null => {
		let latest: Date | null = null;
		for (const e of profileExports) {
			if (e.export_type !== type || !matchesVersionTemplate(e, slug)) continue;
			// A legacy row without a date counts as made long ago.
			const made = e.date_created ?? new Date(0);
			if (!latest || made > latest) latest = made;
		}
		return latest;
	};

	const mapped = versions.map(({ extension_links: _exts, ...v }) => {
		const resumeMadeAt = latestPdf('resume', v.slug);
		const cvMadeAt = latestPdf('cv', v.slug);
		return {
			...v,
			extendsIds: stamps.get(v.id)!.extendsIds,
			hasResumePdf: resumeMadeAt !== null,
			hasCvPdf: cvMadeAt !== null,
			pdfsOutOfDate: pdfsOutOfDate(
				{ resume: resumeMadeAt, cv: cvMadeAt },
				lastPrintedChange(v.id, stamps, printedUpdated)
			)
		};
	});

	// Public resume first, then public CV, then where tailoring starts, then the
	// rest sorted by name
	const pinnedIds = [
		publicResumeVersionId,
		publicCvVersionId,
		baseResumeVersionId,
		baseCvVersionId
	];
	const pinnedSet = new Set(pinnedIds.filter(Boolean));
	const pinned = pinnedIds
		.filter((id): id is number => id !== null)
		.map((id) => mapped.find((v) => v.id === id)!)
		.filter(Boolean);
	// Deduplicate if both point to the same version
	const pinnedUnique = [...new Map(pinned.map((v) => [v.id, v])).values()];
	const rest = mapped.filter((v) => !pinnedSet.has(v.id));

	return {
		versions: [...pinnedUnique, ...rest],
		profileId: layoutData.selectedProfile.id,
		publicResumeVersionId,
		publicCvVersionId,
		baseResumeVersionId,
		baseCvVersionId,
		templates,
		selectedTemplate,
		availableLocales,
		selectedLocale,
		completeExports
	};
};

export const actions: Actions = {
	create: async ({ request, locals, cookies }) => {
		const user = locals.user;
		if (!user) {
			return fail(401, { error: 'Not authenticated' });
		}

		const profileId = await getSelectedProfileId(cookies, user.id);
		if (!profileId) {
			return fail(400, { error: 'No profile selected' });
		}

		const formData = await request.formData();
		let slug = (formData.get('slug') as string)?.trim() || '';
		const name = formData.get('name') as string;
		const extendsIds = formData
			.getAll('extendsIds')
			.map((v) => parseInt(v as string))
			.filter((v) => !isNaN(v));

		// The rules every caller keeps (createVersion): a slug from the name when
		// none is given, never a reserved one, and unique on the profile, which
		// this form did not check, so two versions could share every item tag.
		let created: { id: number; slug: string };
		try {
			created = await inDirectTransaction(async () => {
				await holdVersions(profileId, 'update');
				const made = await createVersion(profileId, { name, slug });
				for (const parentId of extendsIds) {
					const parent = await db.query.profile_versions.findFirst({
						where: and(
							eq(profile_versions.id, parentId),
							eq(profile_versions.profile_id, profileId)
						)
					});
					if (parent) {
						await db.insert(profile_version_extensions).values({
							extender_id: made.id,
							extended_id: parentId
						});
					}
				}
				// Built on an anonymous version it is one too, and an earlier version
				// can have had this slug and left its PDFs.
				await removeNamedPdfs(profileId);
				return made;
			});
		} catch (e) {
			if (e instanceof VersionError) return fail(400, { error: e.message });
			throw e;
		}
		slug = created.slug;

		// The version is saved whether or not its PDFs can be made now.
		const limited = await pdfLimit(user.id);
		if (!limited) generateVersionPdfs(profileId, slug.trim()).catch(console.error);

		return { success: true, pdfsNotMade: limited };
	},

	generateExports: async ({ request, locals, cookies }) => {
		const user = locals.user;
		if (!user) return fail(401, { error: 'Not authenticated' });

		const profileId = await getSelectedProfileId(cookies, user.id);
		if (!profileId) return fail(400, { error: 'No profile selected' });

		const formData = await request.formData();
		const slug = (formData.get('slug') as string) || '';
		if (!slug) return fail(400, { error: 'No version specified' });

		// Validate the requested template against this profile's templates.
		const rawTemplate = (formData.get('template') as string) || DEFAULT_TEMPLATE_ID;
		const templates = await getResumeTemplatesForProfile(profileId);
		const templateId = templates.some((t) => t.slug === rawTemplate)
			? rawTemplate
			: DEFAULT_TEMPLATE_ID;

		const version = await db.query.profile_versions.findFirst({
			where: and(eq(profile_versions.profile_id, profileId), eq(profile_versions.slug, slug))
		});
		if (!version) return fail(404, { error: 'Version not found' });

		const rawLocale = (formData.get('locale') as string) || '';
		const locale = isKnownLocale(rawLocale) && rawLocale !== BASE_LOCALE ? rawLocale : null;

		const limited = await pdfLimit(user.id);
		if (limited) return fail(429, { error: limited });
		try {
			const made = await generateVersionPdfs(
				profileId,
				slug,
				templateForStorage(templateId),
				locale
			);
			if (!made) return fail(400, { error: 'This profile has no address yet' });
		} catch (err) {
			console.error('[profile/resume] PDF render failed for', slug, err);
			return fail(500, { error: "The PDFs couldn't be made. Try again in a moment." });
		}

		return { success: true, generatedSlug: slug, template: templateId, locale };
	},

	/** Make and store the complete profile's PDF and Word file in one language. */
	generateComplete: async ({ request, locals, cookies }) => {
		const user = locals.user;
		if (!user) return fail(401, { error: 'Not authenticated' });

		const profileId = await getSelectedProfileId(cookies, user.id);
		if (!profileId) return fail(400, { error: 'No profile selected' });

		const profile = await db.query.profiles.findFirst({
			where: eq(profiles.id, profileId),
			columns: { slug: true }
		});
		if (!profile?.slug) return fail(400, { error: 'This profile has no address yet' });

		const formData = await request.formData();
		const rawLocale = (formData.get('locale') as string) || '';
		// loadCompleteProfile checks ownership and resolves the language.
		const complete = await loadCompleteProfile(profile.slug, user.id, rawLocale || null);
		const limited = await pdfLimit(user.id);
		if (limited) return fail(429, { error: limited });
		try {
			await generateCompleteProfileExports(complete);
		} catch (err) {
			console.error('[profile/resume] Complete profile render failed:', err);
			return fail(500, { error: "The files couldn't be made. Try again in a moment." });
		}

		return { success: true, generatedSlug: COMPLETE_EXPORT_TYPE };
	}
};
