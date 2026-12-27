/**
 * The resume versions an import brings: how many it may, and their PDFs.
 */
import { ImportArchiveTooLargeError } from '#lib/server/export/export-zip.ts';
import { generateVersionPdfs } from '#lib/server/profile/generate-version-pdfs.ts';

/** Far more library versions than anyone keeps; each is two documents to print (SEC-006). */
export const MAX_IMPORT_VERSIONS = 50;

type ImportedVersion = { slug?: string | null; name?: string | null };

/** Refuse a file with more versions than an import takes, before anything is written. */
export function requireImportableVersions(versions: readonly unknown[] | null | undefined): void {
	if ((versions?.length ?? 0) > MAX_IMPORT_VERSIONS) {
		throw new ImportArchiveTooLargeError(
			`This file holds ${versions?.length} resume versions, and an import takes ${MAX_IMPORT_VERSIONS} at most.`
		);
	}
}

let printing: Promise<void> = Promise.resolve();

/**
 * Print an import's versions one after another, behind those of any import
 * before it. Nobody is waiting for these, and one line of them leaves a
 * browser free for whoever asks for a PDF meanwhile (SEC-006). Never rejects.
 */
export function printImportedVersions(
	profileId: number,
	versions: readonly ImportedVersion[] | null | undefined
): Promise<void> {
	const slugs = new Set((versions ?? []).flatMap((v) => v.slug || v.name || []));
	printing = printing.then(async () => {
		for (const slug of slugs) {
			try {
				await generateVersionPdfs(profileId, slug);
			} catch (err) {
				console.error(`[import] No PDF for version "${slug}" of profile ${profileId}:`, err);
			}
		}
	});
	return printing;
}
