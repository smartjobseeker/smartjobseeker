/**
 * Create ZIP export with the media library and uploaded documents
 */

import JSZip from 'jszip';
import type {
	ArchiveFilePayload,
	DocumentFilePayload,
	ExportData,
	TemplateAssetPayload
} from './types';

/**
 * Ceiling on decompressed document text accepted from an import ZIP.
 *
 * Text compresses hard, so without a cap a small upload can expand into
 * gigabytes of heap. Ingest allows 25 MB per source file and 500 MB per
 * archive; this is well above any real profile and far below trouble. Checked
 * per file as we decompress, so overshoot is bounded by one file.
 */
const MAX_IMPORT_DOCUMENT_BYTES = 100 * 1024 * 1024;

/**
 * Ceiling on everything an import ZIP may inflate to, `data.json` included.
 *
 * The upload itself is capped at 100 MB, and what fills a real archive is
 * pictures, which do not compress: an honest one inflates to little more than
 * it weighs. Without a ceiling a few megabytes of zeros named as a picture
 * inflated into the app's memory in full, and every entry the manifest named
 * was held at once.
 */
export const MAX_IMPORT_INFLATED_BYTES = 400 * 1024 * 1024;

/** Ceiling on the entries an import ZIP may hold. A profile has hundreds at most. */
export const MAX_IMPORT_ENTRIES = 20_000;

/** Thrown for an archive over one of the ceilings above; its message is for the person importing. */
export class ImportArchiveTooLargeError extends Error {
	constructor(message: string) {
		super(message);
		this.name = 'ImportArchiveTooLargeError';
	}
}

/** JSZip keeps the size the archive declares for an entry on its internal data object. */
function declaredSize(file: JSZip.JSZipObject): number | null {
	const data = (file as unknown as { _data?: { uncompressedSize?: number } })._data;
	return typeof data?.uncompressedSize === 'number' ? data.uncompressedSize : null;
}

/**
 * Reads entries against one shared allowance.
 *
 * An entry is refused on the size it declares, before anything is inflated,
 * and read as a stream that stops once it passes what is left: the declared
 * size is the archive's own word, and an archive can lie.
 */
function inflateWithin(limit: number) {
	let used = 0;
	const tooLarge = () =>
		new ImportArchiveTooLargeError(
			`This archive unpacks to more than ${Math.round(limit / (1024 * 1024))} MB, which is more than an import takes.`
		);

	return async function read(file: JSZip.JSZipObject): Promise<Buffer> {
		const declared = declaredSize(file);
		if (declared !== null && used + declared > limit) throw tooLarge();

		const chunks: Buffer[] = [];
		let size = 0;
		await new Promise<void>((resolve, reject) => {
			const stream = file.nodeStream('nodebuffer');
			stream.on('data', (chunk: Buffer) => {
				size += chunk.length;
				if (used + size > limit) {
					stream.pause();
					stream.removeAllListeners('data');
					reject(tooLarge());
					return;
				}
				chunks.push(chunk);
			});
			stream.on('error', reject);
			stream.on('end', resolve);
		});
		used += size;
		return Buffer.concat(chunks, size);
	};
}

/**
 * Create a ZIP file containing export data, media files and document text
 */
export async function createExportZip(
	data: ExportData,
	documentFiles: DocumentFilePayload[] = [],
	templateAssets: TemplateAssetPayload[] = [],
	libraryFiles: ArchiveFilePayload[] = []
): Promise<Buffer> {
	const zip = new JSZip();

	// Add JSON data
	zip.file('data.json', JSON.stringify(data, null, 2));

	// Add extracted document text. Already in memory — no I/O to fail on.
	for (const documentFile of documentFiles) {
		zip.file(documentFile.archivePath, documentFile.text);
	}

	// Add CV template assets
	for (const asset of templateAssets) {
		zip.file(asset.archivePath, asset.buffer);
	}

	// Add the media library's originals and drawn renditions
	for (const file of libraryFiles) {
		zip.file(file.archivePath, file.buffer);
	}

	// Generate ZIP buffer
	const buffer = await zip.generateAsync({
		type: 'nodebuffer',
		compression: 'DEFLATE',
		compressionOptions: { level: 6 }
	});

	return buffer;
}

/**
 * Parse a ZIP export file
 */
export async function parseExportZip(
	zipBuffer: Buffer,
	/** The inflated ceiling, for a test that cannot build a 400 MB archive. */
	maxInflatedBytes: number = MAX_IMPORT_INFLATED_BYTES
): Promise<{
	data: ExportData;
	mediaFiles: Map<string, Buffer>;
	documentTexts: Map<string, string>;
	templateAssets: Map<string, Buffer>;
	libraryFiles: Map<string, Buffer>;
	applicationFiles: Map<string, Buffer>;
}> {
	const zip = await JSZip.loadAsync(zipBuffer);
	if (Object.keys(zip.files).length > MAX_IMPORT_ENTRIES) {
		throw new ImportArchiveTooLargeError(
			`This archive holds more than ${MAX_IMPORT_ENTRIES.toLocaleString('en-US')} files, which is more than an import takes.`
		);
	}
	const read = inflateWithin(maxInflatedBytes);

	// Read JSON data
	const dataFile = zip.file('data.json');
	if (!dataFile) {
		throw new Error('Invalid export ZIP: missing data.json');
	}

	const dataJson = (await read(dataFile)).toString('utf-8');
	const data = JSON.parse(dataJson) as ExportData;

	// Read media files
	const mediaFiles = new Map<string, Buffer>();

	if (data.has_media && data.media_files) {
		for (const mediaFile of data.media_files) {
			const file = zip.file(mediaFile.archivePath);
			if (file) {
				const buffer = await read(file);
				mediaFiles.set(mediaFile.path, buffer);
			}
		}
	}

	// Read document text, keyed by archive path so the importer can look each
	// file up from the manifest it is already walking.
	const documentTexts = new Map<string, string>();

	if (data.has_documents && data.documents) {
		let totalBytes = 0;

		for (const document of data.documents) {
			for (const documentFile of document.files ?? []) {
				const file = zip.file(documentFile.archivePath);
				if (!file) continue;

				const text = (await read(file)).toString('utf-8');
				totalBytes += Buffer.byteLength(text, 'utf-8');

				if (totalBytes > MAX_IMPORT_DOCUMENT_BYTES) {
					throw new Error(
						`Export contains more than ${Math.round(MAX_IMPORT_DOCUMENT_BYTES / (1024 * 1024))} MB of document text`
					);
				}

				documentTexts.set(documentFile.archivePath, text);
			}
		}
	}

	// Read CV template assets, keyed by archive path like the document text is.
	const templateAssets = new Map<string, Buffer>();

	for (const template of data.resume_templates ?? []) {
		for (const asset of template.assets ?? []) {
			const file = zip.file(asset.archivePath);
			if (file) {
				templateAssets.set(asset.archivePath, await read(file));
			}
		}
	}

	// Read the media library's files, by the archive paths its rows name.
	const libraryFiles = new Map<string, Buffer>();
	const library = data.media_library;
	if (library) {
		const paths = [
			...(library.items ?? []).map((item) => item.archivePath),
			...(library.renditions ?? []).map((r) => r.archivePath)
		].filter((path): path is string => typeof path === 'string' && path.length > 0);
		for (const path of paths) {
			const file = zip.file(path);
			if (file) libraryFiles.set(path, await read(file));
		}
	}

	// What is attached to the applications of a full-account archive: the files
	// on their timelines and the CVs that were sent, by the paths the rows name.
	const applicationFiles = new Map<string, Buffer>();
	const applications = data.scope === 'full' ? data.applications : undefined;
	if (Array.isArray(applications)) {
		const paths = applications.flatMap((app) => [
			app?.cv_sent_file?.archivePath,
			...(Array.isArray(app?.timeline) ? app.timeline : []).map(
				(entry) => entry?.attachment?.archivePath
			)
		]);
		for (const path of paths) {
			if (typeof path !== 'string' || !path.startsWith('applications/')) continue;
			const file = zip.file(path);
			if (file) applicationFiles.set(path, await read(file));
		}
	}

	return { data, mediaFiles, documentTexts, templateAssets, libraryFiles, applicationFiles };
}
