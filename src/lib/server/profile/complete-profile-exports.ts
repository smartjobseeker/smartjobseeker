/**
 * The complete profile's PDF and Word file, stored like a version's PDFs.
 *
 * Printing it starts a browser and takes several seconds, so it is made when
 * the applicant asks (the Generate button on Resumes & CVs) and stored, and a
 * download serves the stored file. The page says when the profile changed after
 * the files were made (pdf-freshness.ts), and Regenerate replaces them.
 *
 * Both files are made together, as a version's resume and CV are, so their
 * freshness is one question. Only the newest pair per language is kept: unlike
 * a version's PDFs, nothing links to an older one.
 */

import { and, eq, isNull, ne } from 'drizzle-orm';
import { dbDirect as db } from '#lib/server/db/index.ts';
import { profile_exports } from '#lib/server/db/schema.ts';
import { deleteFile } from '#lib/server/files.ts';
import { createProfileExport } from '#lib/server/profile/exports.ts';
import { getLatestExportWithFile } from '#lib/server/profile/export-files.ts';
import { completeProfileDocx } from '#lib/server/profile/complete-profile-docx.ts';
import { completeProfilePdf } from '#lib/server/profile/complete-profile-pdf.ts';
import {
	completeProfileFilename,
	type CompleteProfile
} from '#lib/server/profile/complete-profile.ts';

/** profile_exports.export_type of both files. They belong to no version. */
export const COMPLETE_EXPORT_TYPE = 'complete';

export type CompleteFileType = 'pdf' | 'docx';

/** Make both files, store them, and drop the ones they replace. */
export async function generateCompleteProfileExports(complete: CompleteProfile): Promise<void> {
	// The Word file first: it is quick, and a browser failure then leaves the
	// pair half made rather than leaving the slow half done for nothing.
	const docx = await completeProfileDocx(complete.document);
	const pdf = await completeProfilePdf(complete);
	const made = new Date().toISOString();
	const localeLabel = complete.locale ? ` <${complete.locale}>` : '';

	for (const [fileType, buffer] of [
		['docx', docx],
		['pdf', pdf]
	] as const) {
		const id = await createProfileExport({
			profileId: complete.profileId,
			fileBuffer: buffer,
			filename: completeProfileFilename(complete, fileType),
			fileType,
			exportType: COMPLETE_EXPORT_TYPE,
			locale: complete.locale,
			description: `Complete profile${localeLabel} - Generated ${made}`
		});
		await dropOlder(complete.profileId, complete.locale, fileType, id);
	}
}

/** Delete the stored files of this kind other than `keepId`; the export row goes with its file. */
async function dropOlder(
	profileId: number,
	locale: string | null,
	fileType: CompleteFileType,
	keepId: number
): Promise<void> {
	const older = await db
		.select({ fileId: profile_exports.file_id })
		.from(profile_exports)
		.where(
			and(
				eq(profile_exports.profile_id, profileId),
				eq(profile_exports.export_type, COMPLETE_EXPORT_TYPE),
				eq(profile_exports.file_type, fileType),
				locale ? eq(profile_exports.locale, locale) : isNull(profile_exports.locale),
				ne(profile_exports.id, keepId)
			)
		);
	for (const { fileId } of older) await deleteFile(fileId);
}

/**
 * The stored file, made now when there is none yet: a link to the PDF from
 * before files were stored, or one opened before the first Generate, still
 * downloads rather than answering 404.
 */
export async function completeProfileFile(complete: CompleteProfile, fileType: CompleteFileType) {
	const query = {
		profileId: complete.profileId,
		exportType: COMPLETE_EXPORT_TYPE,
		fileType,
		locale: complete.locale
	} as const;
	const stored = await getLatestExportWithFile(query);
	if (stored) return stored;
	await generateCompleteProfileExports(complete);
	const made = await getLatestExportWithFile(query);
	if (!made) throw new Error(`Complete profile ${fileType} was not stored`);
	return made;
}

/**
 * A stored complete-profile file as a download.
 *
 * The file id is a fresh UUID on every regeneration, so it is the ETag, as in
 * the version PDF routes: `no-cache` makes the browser ask every time, so a
 * regenerated file arrives at once and an unchanged one costs a 304.
 */
export function storedFileResponse(
	request: Request,
	stored: { export: { file_id: string }; buffer: Buffer },
	{ contentType, filename }: { contentType: string; filename: string }
): Response {
	const etag = `"${stored.export.file_id}"`;
	const cacheControl = 'private, no-cache, must-revalidate';
	if (request.headers.get('if-none-match') === etag) {
		return new Response(null, {
			status: 304,
			headers: { ETag: etag, 'Cache-Control': cacheControl }
		});
	}
	return new Response(new Uint8Array(stored.buffer), {
		headers: {
			'Content-Type': contentType,
			'Content-Disposition': `attachment; filename="${filename}"`,
			'Cache-Control': cacheControl,
			ETag: etag
		}
	});
}
