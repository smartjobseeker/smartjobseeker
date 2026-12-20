/**
 * What the CV preview (/profile/preview) shows: which document, version,
 * template and language.
 *
 * The preview is opened from the profile editor's tab bar, without a choice in
 * its link, so it has to pick one itself. The order, per part:
 *
 * 1. what the page's own pickers put in the URL;
 * 2. what was picked last time, remembered in a cookie, so someone who checks
 *    their "Backend CV" in German does not pick it again on every visit;
 * 3. a default: the public resume version, which is the one other people see,
 *    or else the public CV version, or else the newest version. The load
 *    passes the version tailoring starts from where nothing is public.
 *
 * Each part is checked against what the profile has, since a remembered version
 * can have been deleted and a template unpublished since.
 */

import { DEFAULT_TEMPLATE_ID } from '#lib/resume-templates.ts';
import { BASE_LOCALE } from '#lib/resume-translations.ts';
import { profileDocUrl } from '#lib/utils/profile-doc-url.ts';

export type PreviewDoc = 'resume' | 'cv' | 'complete';

export const PREVIEW_DOCS: readonly PreviewDoc[] = ['resume', 'cv', 'complete'];

export interface PreviewChoice {
	doc: PreviewDoc;
	/** A library version's slug. Null when the profile has none, or for the complete profile. */
	version: string | null;
	template: string;
	lang: string;
}

export interface PreviewOptions {
	/** The library versions' slugs, newest first. */
	versions: string[];
	publicResumeVersion: string | null;
	publicCvVersion: string | null;
	/** The profile's published template slugs, the built-in one left out. */
	templates: string[];
	/** The languages the profile has, English included. */
	locales: string[];
}

/** Where the cookie that remembers the last choice lives. */
export const PREVIEW_COOKIE = 'cv_preview';

function isDoc(value: unknown): value is PreviewDoc {
	return typeof value === 'string' && (PREVIEW_DOCS as readonly string[]).includes(value);
}

/** The cookie's value, or an empty choice when it is missing or not ours. */
export function parseRemembered(raw: string | undefined): Partial<PreviewChoice> {
	if (!raw) return {};
	try {
		const parsed: unknown = JSON.parse(raw);
		if (!parsed || typeof parsed !== 'object') return {};
		const p = parsed as Record<string, unknown>;
		return {
			doc: isDoc(p.doc) ? p.doc : undefined,
			version: typeof p.version === 'string' ? p.version : undefined,
			template: typeof p.template === 'string' ? p.template : undefined,
			lang: typeof p.lang === 'string' ? p.lang : undefined
		};
	} catch {
		return {};
	}
}

/** The choice the URL makes, from the pickers' parameters. */
export function askedChoice(params: URLSearchParams): Partial<PreviewChoice> {
	const doc = params.get('doc');
	return {
		doc: isDoc(doc) ? doc : undefined,
		version: params.get('version') ?? undefined,
		template: params.get('template') ?? undefined,
		lang: params.get('lang') ?? undefined
	};
}

export function pickPreview(
	asked: Partial<PreviewChoice>,
	remembered: Partial<PreviewChoice>,
	options: PreviewOptions
): PreviewChoice {
	const has = (slug: string | null | undefined): slug is string =>
		!!slug && options.versions.includes(slug);

	const doc: PreviewDoc =
		asked.doc ??
		remembered.doc ??
		(has(options.publicResumeVersion) ? 'resume' : has(options.publicCvVersion) ? 'cv' : 'resume');

	// The complete profile prints every row, and no version decides it.
	let version: string | null = null;
	if (doc !== 'complete') {
		const ownPublic = doc === 'cv' ? options.publicCvVersion : options.publicResumeVersion;
		const otherPublic = doc === 'cv' ? options.publicResumeVersion : options.publicCvVersion;
		version =
			[asked.version, remembered.version, ownPublic, otherPublic, options.versions[0]].find(has) ??
			null;
	}

	const templates = [DEFAULT_TEMPLATE_ID, ...options.templates];
	const template =
		[asked.template, remembered.template].find((t) => !!t && templates.includes(t)) ??
		DEFAULT_TEMPLATE_ID;

	const lang =
		[asked.lang, remembered.lang].find((l) => !!l && options.locales.includes(l)) ?? BASE_LOCALE;

	return { doc, version, template, lang };
}

/** The preview's own query string for a choice, as its pickers write it. */
export function previewQuery(choice: PreviewChoice): string {
	const params = new URLSearchParams({
		doc: choice.doc,
		template: choice.template,
		lang: choice.lang
	});
	if (choice.version) params.set('version', choice.version);
	return `?${params}`;
}

/** The document page the preview frames. */
export function previewDocumentUrl(profileSlug: string, choice: PreviewChoice): string {
	if (choice.doc === 'complete') {
		const path = `/p/${profileSlug}/complete`;
		return choice.lang === BASE_LOCALE ? path : `${path}?lang=${encodeURIComponent(choice.lang)}`;
	}
	return profileDocUrl({
		profileSlug,
		docType: choice.doc,
		versionSlug: choice.version,
		// Named even when it is the public one, so the preview does not change
		// under the user when the public version does.
		isPublicVersion: false,
		template: choice.template,
		locale: choice.lang
	});
}

/**
 * What a framed document shows, as one string: its text, and the links and
 * pictures in it. Two loads of the same document compare equal exactly when a
 * reader would see no difference between them.
 *
 * Scripts are left out because the page's hydration data carries the whole
 * profile, rows this document holds back included: an edit to one of those
 * changes the data and leaves the page as it was, which is the case this is
 * for.
 */
export function documentFingerprint(doc: Document): string {
	if (!doc.body) return '';
	const body = doc.body.cloneNode(true) as HTMLElement;
	body.querySelectorAll('script, style, template, noscript').forEach((el) => el.remove());
	const refs = [...body.querySelectorAll('a[href], img[src]')].map(
		(el) => el.getAttribute('href') ?? el.getAttribute('src')
	);
	const text = (body.textContent ?? '').replace(/\s+/g, ' ').trim();
	return [text, ...refs].join('\n');
}

export interface UnchangedNotice {
	title: string;
	/** Why an edit can leave this document as it was, likeliest first. */
	reasons: string[];
}

/**
 * What the preview says when a change to the profile reloaded the document and
 * nothing on it changed: an edit to a row this document holds back looks
 * exactly like an edit that did not save, unless something says which.
 */
export function unchangedNotice(shown: {
	doc: PreviewDoc;
	/** The version's name, for a resume or CV. */
	version: string | null;
	/** The template's name, null for the standard one. */
	template: string | null;
	/** The language's name, null for the base language. */
	language: string | null;
}): UnchangedNotice {
	const noun = { resume: 'resume', cv: 'CV', complete: 'complete profile' }[shown.doc];
	const where = [
		shown.version && `version “${shown.version}”`,
		shown.template && `template “${shown.template}”`,
		shown.language && `in ${shown.language}`
	].filter(Boolean);
	const title =
		`The last change to your profile doesn't show on this ${noun}` +
		(where.length ? ` (${where.join(', ')}).` : '.');

	const reasons: string[] = [];
	if (shown.doc !== 'complete') {
		reasons.push(
			`The entry is switched off for the ${noun}, under Show on in its editor.`,
			shown.version
				? `The entry is kept off “${shown.version}”, or shown only on other versions.`
				: 'The entry is shown only on certain versions.'
		);
	}
	if (shown.language) {
		reasons.push(
			`The change was made in another language, and this shows the ${shown.language} text.`
		);
	}
	reasons.push(
		shown.doc === 'complete'
			? 'What changed is a setting no document prints.'
			: shown.template
				? `The “${shown.template}” template doesn't print that part, or what changed is a setting no document prints.`
				: "This template doesn't print that part, or what changed is a setting no document prints."
	);
	return { title, reasons };
}
