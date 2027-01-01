import { dbDirect as db } from '#lib/server/db/index.ts';
import { profile_exports } from '#lib/server/db/schema.ts';
import { deleteFile, uploadFile } from '#lib/server/files.ts';
import { reapFileRefs } from '#lib/server/uploads/reap.ts';
import { and, desc, eq, inArray, isNull, type SQL } from 'drizzle-orm';
import type { Buffer } from 'buffer';

interface CreateExportOptions {
	profileId: number;
	fileBuffer: Buffer;
	filename: string;
	fileType: 'pdf' | 'html' | 'json' | 'txt' | 'docx' | 'zip';
	exportType: 'resume' | 'cv' | 'structured_data' | 'complete';
	exportFormat?: string;
	template?: string | null;
	/** Locale the export was rendered in; null/undefined = base English. */
	locale?: string | null;
	description?: string;
	sourceUrl?: string;
}

export async function createProfileExport(options: CreateExportOptions): Promise<number> {
	let uploadedFile;

	try {
		// Upload file
		uploadedFile = await uploadFile({
			filename: options.filename,
			buffer: options.fileBuffer,
			title: options.filename,
			description: options.description
		});

		// Create database record
		const [exportRecord] = await db
			.insert(profile_exports)
			.values({
				profile_id: options.profileId,
				file_id: uploadedFile.id,
				file_type: options.fileType,
				export_type: options.exportType,
				export_format: options.exportFormat,
				template: options.template ?? null,
				locale: options.locale ?? null,
				description: options.description,
				source_url: options.sourceUrl,
				date_created: new Date(),
				date_updated: new Date()
			})
			.returning();

		return exportRecord.id;
	} catch (error) {
		// Cleanup: delete uploaded file if database insert fails
		if (uploadedFile?.id) {
			await deleteFile(uploadedFile.id).catch(() => {});
		}
		throw error;
	}
}

/** How many of its data exports a profile keeps. Each can be hundreds of MB, and none counts toward storage. */
export const KEPT_DATA_EXPORTS = 5;

/** Delete a profile's data exports past the newest few, files included (SEC-021). */
export async function dropOlderDataExports(profileId: number): Promise<void> {
	await dropPastNewest(
		KEPT_DATA_EXPORTS,
		and(
			eq(profile_exports.profile_id, profileId),
			eq(profile_exports.export_type, 'structured_data')
		)
	);
}

/** How many prints of one document are kept. Its link answers with the newest. */
export const KEPT_VERSION_PDFS = 3;

/** Delete the prints of one document (version, template and language) past the newest few (SEC-021). */
export async function dropOlderVersionPdfs(of: {
	profileId: number;
	exportType: 'resume' | 'cv';
	exportFormat: string;
	template: string | null;
	locale: string | null;
}): Promise<void> {
	await dropPastNewest(
		KEPT_VERSION_PDFS,
		and(
			eq(profile_exports.profile_id, of.profileId),
			eq(profile_exports.file_type, 'pdf'),
			eq(profile_exports.export_type, of.exportType),
			eq(profile_exports.export_format, of.exportFormat),
			of.template ? eq(profile_exports.template, of.template) : isNull(profile_exports.template),
			of.locale ? eq(profile_exports.locale, of.locale) : isNull(profile_exports.locale)
		)
	);
}

async function dropPastNewest(kept: number, which: SQL | undefined): Promise<void> {
	const older = await db
		.select({ id: profile_exports.id, fileId: profile_exports.file_id })
		.from(profile_exports)
		.where(which)
		.orderBy(desc(profile_exports.date_created), desc(profile_exports.id))
		.offset(kept);
	if (older.length === 0) return;
	await db.delete(profile_exports).where(
		inArray(
			profile_exports.id,
			older.map(({ id }) => id)
		)
	);
	await reapFileRefs({ fileIds: older.map(({ fileId }) => fileId), mediaPaths: [] });
}
