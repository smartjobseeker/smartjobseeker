/**
 * The load of the public resume and CV pages (/p/[slug]/resume and /cv). The
 * two differ only in which document they are, so they share this rather than
 * keep two copies that drift apart.
 */

import { error, type RequestEvent } from '@sveltejs/kit';
import { getProfileForPublicPage } from '#lib/server/profile/default.ts';
import { checkProfileAccess, getVersionIdBySlug } from '#lib/server/profile/access-control.ts';
import { incrementTokenVisit } from '#lib/server/auth/token-validation.ts';
import { getResumeTemplate } from '#lib/server/profile/resume-templates.ts';
import { DEFAULT_TEMPLATE_ID } from '#lib/resume-templates.ts';
import { isKnownLocale } from '#lib/resume-translations.ts';
import { applyTranslations, loadTranslator } from '#lib/server/profile/translations.ts';
import { applyFieldVariants, loadFieldVariants } from '#lib/server/profile/field-variants.ts';
import {
	pageIsAnonymous,
	pageProfile,
	type PageDocument,
	type RowDecision
} from '#lib/server/profile/page-profile.ts';
import { publicPageRobots } from '#lib/server/profile/public-robots.ts';
import { anonymousTemplate } from '#lib/server/profile/anonymity.ts';
import {
	applySkillWords,
	loadDocumentSkillWords,
	renderedVersionId
} from '#lib/server/profile/skill-words.ts';

interface PublicDocumentEvent {
	params: { slug: string };
	url: URL;
	locals: Pick<App.Locals, 'user' | 'documentLocale'>;
	setHeaders: RequestEvent['setHeaders'];
}

export async function loadPublicDocument(
	{ params, url, locals, setHeaders }: PublicDocumentEvent,
	document: PageDocument
) {
	const { slug } = params;
	const token = url.searchParams.get('t');

	const profile = await getProfileForPublicPage(slug);
	if (!profile) {
		throw error(404, 'Not found');
	}

	const accessResult = await checkProfileAccess({
		profile,
		token,
		userId: locals.user?.id,
		routeType: document
	});
	if (!accessResult.allowed) {
		throw error(accessResult.statusCode, accessResult.message);
	}

	// What a share link opens is not for search engines (SEC-032).
	const robots = await publicPageRobots(profile.user_id, accessResult.accessType !== 'token');
	if (robots) setHeaders({ 'X-Robots-Tag': robots });

	// Increment visit counter if token was used
	if (accessResult.accessType === 'token' && accessResult.tokenId) {
		await incrementTokenVisit(accessResult.tokenId);
	}

	// Resolve version: from access control, query param, or public version fallback
	let versionId = accessResult.versionId;
	if (!versionId && accessResult.accessType === 'owner') {
		const versionSlug = url.searchParams.get('version');
		// The owner sees what others see, or with nothing public, the version
		// tailoring starts from.
		const publicVersionId =
			document === 'cv'
				? (profile.public_cv_version_id ?? profile.base_cv_version_id)
				: (profile.public_resume_version_id ?? profile.base_resume_version_id);
		if (versionSlug) {
			versionId = (await getVersionIdBySlug(profile.id, versionSlug)) ?? undefined;
		} else if (publicVersionId) {
			// Fall back to public version when no specific version requested
			versionId = publicVersionId;
		}
	}

	const { profile: page, ...rendered } = await renderDocument(profile, {
		document,
		versionId,
		versionSlug: url.searchParams.get('version'),
		templateSlug: url.searchParams.get('template'),
		lang: url.searchParams.get('lang')
	});
	locals.documentLocale = rendered.locale;

	return { ...rendered, profile: page, accessType: accessResult.accessType };
}

type LoadedProfile = NonNullable<Awaited<ReturnType<typeof getProfileForPublicPage>>>;

/**
 * A loaded profile as one document prints it: in its template and language,
 * with its version's wordings and words, and only the rows it prints. Changes
 * the tree it is given.
 */
export async function renderDocument(
	profile: LoadedProfile,
	{
		document,
		versionId,
		versionSlug = null,
		templateSlug,
		lang,
		decide
	}: {
		document: PageDocument;
		versionId: number | null | undefined;
		/** The version the renderer falls back to when there is no id. */
		versionSlug?: string | null;
		templateSlug: string | null | undefined;
		lang: string | null | undefined;
		/** Rows to carry that the document leaves out: see pageProfile. */
		decide?: RowDecision;
	}
) {
	// The selected presentation template (a DB-backed template config), or null
	// for the built-in default renderer.
	const template =
		templateSlug && templateSlug !== DEFAULT_TEMPLATE_ID
			? await getResumeTemplate(profile.id, templateSlug)
			: null;

	// Overlay non-English translations onto the profile tree (in place) so the
	// render components stay language-agnostic. Base/unknown locale is a no-op.
	const translator = await loadTranslator(profile.id, isKnownLocale(lang) ? lang : null);
	applyTranslations(profile, translator);

	// Then the wording this document prints for the fields that have
	// alternatives — the profile's title and summary, a role's position — if
	// the version or one it builds on picked any, or the template uses one by
	// default. After the translations, whose language a wording has to match.
	// See server/profile/field-variants.ts for the order.
	applyFieldVariants(
		profile,
		await loadFieldVariants(profile.id, versionId, translator, template?.id ?? null)
	);

	// Then the skill words this version carries: a job's own word for something
	// the profile holds under another name, printed on this document only. See
	// server/profile/skill-words.ts. Asked of the version the renderer will
	// apply, which falls back to `?version=` when the load resolved none.
	const shownVersionId = renderedVersionId(profile, versionId, versionSlug);
	applySkillWords(
		profile,
		await loadDocumentSkillWords(profile, shownVersionId),
		document,
		shownVersionId
	);

	// Only what the page renders: the tree is serialised into it, and the rest
	// of it is private, the rows this document leaves out included. See
	// server/profile/page-profile.ts.
	const page = pageProfile(profile, shownVersionId, translator.locale, document, decide);

	return {
		document,
		profile: page,
		locale: translator.locale,
		versionId,
		// Without the brand's contact points when the document is anonymous:
		// they stand in for the applicant's own and name them too.
		template: pageIsAnonymous(page) ? anonymousTemplate(template) : template
	};
}
