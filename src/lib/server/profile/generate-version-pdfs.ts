import { launchBrowser } from '#lib/server/browser/utils.ts';
import { dbDirect as db, inDirectTransaction } from '#lib/server/db/index.ts';
import { eq } from 'drizzle-orm';
import { profiles } from '#lib/server/db/schema.ts';
import { createProfileExport, dropOlderVersionPdfs } from '#lib/server/profile/exports.ts';
import { holdVersions, keepsMoreBack, versionAnonymity } from '#lib/server/profile/anonymity.ts';
import { printKeepingEntriesWhole } from '#lib/server/profile/page-breaks.ts';
import { buildExportUrl } from '#lib/server/utils/export-url-builder.ts';
import { authenticateRenderPage } from '#lib/server/profile/render-auth.ts';
import { getResumeTemplate } from '#lib/server/profile/resume-templates.ts';
import { isKnownLocale } from '#lib/resume-translations.ts';

const APP_INTERNAL_URL = 'http://localhost:5173';

/**
 * Everything that must finish before a page may be printed.
 *
 * `networkidle` is not enough and the difference is a whole page. Images decode
 * after the requests settle, and — the one that actually bit — **webfonts do
 * too**: print before `document.fonts.ready` and the text lays out in a fallback
 * face whose metrics are not the template's, so lines wrap differently and the
 * document gets longer.
 *
 * This lived inline in the export and nowhere else, so `page-fit.ts` printed
 * straight after `networkidle` and counted a fallback-font render. It reported
 * three pages for a document the applicant downloaded as two, and the fit loop
 * trimmed nine years of one role to fix an overflow that existed only in the
 * measurement. Shared now, for the same reason `pdfSettingsFor` is: two renders
 * that must agree cannot be two copies of the steps.
 */
/**
 * The one method this needs, rather than a Page type from a package the OSS tree
 * does not depend on directly — the browser helper imports `patchright`, not
 * `playwright`, and naming the concrete type here failed to resolve.
 */
type PrintablePage = { evaluate: (fn: () => Promise<void>) => Promise<void> };

export async function settleForPrint(page: PrintablePage): Promise<void> {
	await page.evaluate(async () => {
		const images = Array.from(document.querySelectorAll('img'));
		await Promise.all(
			images.map(
				(img) =>
					new Promise<void>((resolve) => {
						if (img.complete) return resolve();
						img.onload = () => resolve();
						img.onerror = () => resolve();
					})
			)
		);
		await document.fonts.ready;
	});
}

/**
 * The built-in default renderer (ProfileDisplay) has no `@page` rule, so the
 * PDF's page box is defined by these server-side margins.
 */
const DEFAULT_PDF_SETTINGS = {
	format: 'A4' as const,
	waitForFonts: true,
	// Side margins are 0.4in (not 0.5in) so the PDF text column (~717px on A4)
	// matches the on-screen sheet (DocumentSheet: w-782px minus px-8 = 718px);
	// wider margins made lines wrap in the PDF that don't wrap in the HTML view.
	margin: {
		top: '0.4in',
		right: '0.4in',
		bottom: '0.4in',
		left: '0.4in'
	},
	printBackground: true,
	preferCSSPageSize: false
};

/**
 * DB-backed templates (rendered by StructuredResume) are full-bleed: their
 * decoration paints to the sheet edge, so they render with zero page margin.
 * Margins live here (not in the template's CSS) because an `@page` rule can't
 * be Svelte-scoped — a template's `@page { margin: 0 }` would leak onto the
 * default renderer, which shares the route bundle, and strip its margins.
 */
const TEMPLATE_PDF_SETTINGS = {
	format: 'A4' as const,
	waitForFonts: true,
	margin: { top: '0', right: '0', bottom: '0', left: '0' },
	printBackground: true,
	preferCSSPageSize: false
};

/**
 * Default renderer uses fixed server margins; DB templates use their own CSS @page.
 *
 * Exported because `page-fit.ts` has to render with exactly these settings. A
 * page count taken at different margins is a count of a different document, and
 * for a branded template the gap is 0.8in of usable height — five or six lines a
 * page. It measured three pages where the export produced two, and the fit loop
 * trimmed a career to solve an overflow that only existed in the measurement.
 */
export function pdfSettingsFor(template: string | null) {
	return template ? TEMPLATE_PDF_SETTINGS : DEFAULT_PDF_SETTINGS;
}

const DOC_TYPES = [
	{ type: 'resume', display: 'Resume' },
	{ type: 'cv', display: 'CV' }
] as const;

/** Prints that wait for a browser, by what they print. */
const waiting = new Map<string, Promise<boolean>>();

/**
 * Render and store a version's resume and CV. True once both are; false for a
 * profile that has no page to print. Anything that goes wrong throws.
 *
 * Asking again while the same print waits for a browser gets that one: it reads
 * the page once it has started, so it will hold whatever was changed since.
 */
export function generateVersionPdfs(
	profileId: number,
	versionSlug: string,
	template: string | null = null,
	locale: string | null = null
): Promise<boolean> {
	const key = JSON.stringify([profileId, versionSlug, template, locale]);
	const same = waiting.get(key);
	if (same) return same;

	const started = () => {
		if (waiting.get(key) === print) waiting.delete(key);
	};
	const print: Promise<boolean> = printVersion(
		profileId,
		versionSlug,
		template,
		locale,
		started
	).finally(started);
	waiting.set(key, print);
	return print;
}

async function printVersion(
	profileId: number,
	versionSlug: string,
	template: string | null,
	locale: string | null,
	started: () => void
): Promise<boolean> {
	const readProfile = () =>
		db.query.profiles.findFirst({
			where: eq(profiles.id, profileId),
			columns: { slug: true, name: true, user_id: true }
		});
	const owner = await readProfile();

	if (!owner?.slug) {
		console.error(`[generate-version-pdfs] Profile ${profileId} not found or missing slug`);
		return false;
	}

	if (!owner.user_id) {
		console.error(`[generate-version-pdfs] Profile ${profileId} has no user_id`);
		return false;
	}

	/** The version of that name as it is now; no id when there is none. */
	const named = async () =>
		[...(await versionAnonymity(profileId))].find(([, v]) => v.slug === versionSlug) ?? [];
	const [versionId] = await named();
	// An application's record of what was sent names all three, and an import
	// writes that record: each new name would be one more pair of files (SEC-021).
	if (
		!versionId ||
		(template && !(await getResumeTemplate(profileId, template))) ||
		(locale && !isKnownLocale(locale))
	) {
		throw new Error(`"${versionSlug}" is no version of this profile in that template and language`);
	}

	const context = await launchBrowser({ headless: true, owner: owner.user_id });
	// From here on it reads what it prints, so a change after this needs a new one.
	started();

	try {
		const [profile, [nowId, version]] = await Promise.all([readProfile(), named()]);
		if (!profile?.slug || profile.user_id !== owner.user_id || nowId !== versionId) {
			throw new Error(`"${versionSlug}" was changed while its PDFs waited for a browser`);
		}
		// An anonymous document's file name is the first thing its reader sees of it.
		const anonymous = version?.anonymous ?? false;

		const page = await context.newPage();
		await page.setViewportSize({ width: 1200, height: 1600 });

		// The owner's view of the page, asked for with the internal render
		// headers, which only requests to the app carry.
		await authenticateRenderPage(page, APP_INTERNAL_URL, owner.user_id);

		const templateQuery = template ? `&template=${template}` : '';
		const templateLabel = template ? ` [${template}]` : '';
		const localeQuery = locale ? `&lang=${locale}` : '';
		const localeLabel = locale ? ` <${locale}>` : '';

		for (const doc of DOC_TYPES) {
			const route = `p/${profile.slug}/${doc.type}?version=${versionSlug}${templateQuery}${localeQuery}`;
			const url = `${APP_INTERNAL_URL}/${route}`;

			console.log(
				`[generate-version-pdfs] Generating ${doc.display} PDF for "${versionSlug}"${templateLabel}${localeLabel}...`
			);

			const response = await page.goto(url, {
				waitUntil: 'networkidle',
				timeout: 30000
			});
			// An error page prints as well as any other, over the last good file.
			if (!response?.ok()) {
				throw new Error(`${doc.display} page answered ${response?.status() ?? 'nothing'}`);
			}

			await settleForPrint(page);

			// A role a page break splits moves to the next page when that costs no
			// page and splits nothing else (page-breaks.ts).
			const buffer = await printKeepingEntriesWhole(page, pdfSettingsFor(template));

			const displayName = anonymous ? null : profile.name || `Profile ${profileId}`;
			const docLabel = doc.type === 'cv' ? 'CV' : 'Resume';
			const filename = `${[displayName, docLabel, versionSlug, template, locale]
				.filter(Boolean)
				.join(' - ')}.pdf`;

			const sourceUrl = buildExportUrl({ route });

			await inDirectTransaction(async () => {
				// The version can be made anonymous while this prints, told to hide a
				// detail, or renamed on the way. The files stored before that have been taken down
				// (stored-version-pdfs.ts), and this would be one more.
				await holdVersions(profileId, 'share');
				const [storedId, now] = await named();
				if (storedId !== versionId || (now && keepsMoreBack(version, now))) {
					throw new Error(`"${versionSlug}" was changed while its PDFs were printing`);
				}
				await createProfileExport({
					profileId,
					fileBuffer: buffer,
					filename,
					fileType: 'pdf',
					exportType: doc.type,
					exportFormat: versionSlug,
					template,
					locale,
					description: `${doc.display} (${versionSlug})${templateLabel}${localeLabel} - Generated ${new Date().toISOString()}`,
					sourceUrl
				});
			});

			await dropOlderVersionPdfs({
				profileId,
				exportType: doc.type,
				exportFormat: versionSlug,
				template,
				locale
			}).catch((err) => console.error('[generate-version-pdfs] Older PDFs not removed:', err));

			console.log(
				`[generate-version-pdfs] ${doc.display} PDF saved (${(buffer.length / 1024).toFixed(1)} KB)`
			);
		}

		console.log(`[generate-version-pdfs] Done generating PDFs for version "${versionSlug}"`);
		return true;
	} finally {
		await context.close();
	}
}
