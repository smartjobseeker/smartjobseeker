/**
 * Local file storage
 *
 * Stores files on the local filesystem under uploads/files/{uuid}.{ext}
 * and tracks metadata in the files table.
 */

import { writeFile, readFile, mkdir, unlink } from 'node:fs/promises';
import { join, extname } from 'node:path';
import { randomUUID } from 'node:crypto';
import { dbDirect as db } from '#lib/server/db/index.ts';
import { onRollback } from '#lib/server/db/ambient-transaction.ts';
import { eq } from 'drizzle-orm';
import { files } from '#lib/server/db/schema.ts';

const UPLOADS_DIR = join(process.cwd(), 'uploads', 'files');

interface UploadFileOptions {
	filename: string;
	buffer: Buffer;
	/**
	 * The id to store it under, when the caller has one already. A grant for a
	 * library upload carries the id its file will get, which is what makes the
	 * grant single use (`mcp/upload-grants.ts`): a second store under the same
	 * id is refused rather than written over the first.
	 */
	id?: string;
	title?: string;
	description?: string;
	/**
	 * The type to record, when the caller knows it better than the extension
	 * table does. The media library stores SVG originals, which this table
	 * leaves out on purpose: adding `.svg` here would also open the document
	 * and MCP upload doors to it.
	 */
	mimeType?: string;
}

interface UploadedFile {
	id: string;
	filename_disk: string;
	filename_download: string;
	type: string;
	filesize: number;
}

const EXT_TO_MIME: Record<string, string> = {
	'.pdf': 'application/pdf',
	'.doc': 'application/msword',
	'.docx': 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
	'.html': 'text/html',
	'.htm': 'text/html',
	'.json': 'application/json',
	'.txt': 'text/plain',
	// A recruiter's email, read by documents/extract-email.ts. The Activity tab
	// took these all along (its form checks no list), stored as octet-stream,
	// while MCP's request_file_upload refused them for not being here.
	'.eml': 'message/rfc822',
	'.zip': 'application/zip',
	'.jpg': 'image/jpeg',
	'.jpeg': 'image/jpeg',
	'.png': 'image/png',
	'.webp': 'image/webp',
	'.gif': 'image/gif'
};

function getMimeType(filename: string): string {
	const ext = extname(filename).toLowerCase();
	return EXT_TO_MIME[ext] || 'application/octet-stream';
}

/** The extensions this store can type, as a sentence for a refusal to quote. */
export const SUPPORTED_UPLOAD_EXTENSIONS = Object.keys(EXT_TO_MIME);

/**
 * Whether a filename is one this store recognises.
 *
 * The same list `getMimeType` reads rather than a second one beside it: a door
 * that accepted what the store could not type would write `application/
 * octet-stream` rows that download as unopenable files, and the divergence
 * would only show up in someone's Downloads folder.
 */
export function isSupportedUpload(filename: string): boolean {
	return extname(filename).toLowerCase() in EXT_TO_MIME;
}

/**
 * A `Content-Disposition` value for a file whose name somebody chose.
 *
 * That name can hold quotes, newlines and any script, and a header holds none
 * of them: `new Response` throws on a character past Latin-1, so a name in
 * Polish, or with the long dash a word processor writes, made the file
 * impossible to download. Both forms are emitted: the quoted one in plain
 * ASCII for old clients, and `filename*` with the name as it is, which every
 * current browser prefers.
 */
export function contentDisposition(name: string | null | undefined, inline = false): string {
	const clean =
		(name ?? '')
			// Half of a pair, from a name cut off inside an emoji: encodeURIComponent
			// throws on one.
			.replace(/\p{Surrogate}/gu, '')
			.split(/[\\/]/)
			.pop()
			?.replace(/["\p{Cc}]/gu, '')
			.trim() || 'file';
	const ascii = clean
		.normalize('NFKD')
		.replace(/\p{M}/gu, '')
		.replace(/[^\x20-\x7e]/gu, '_')
		.replace(/["\\/]/g, '_');
	// The four encodeURIComponent leaves alone that RFC 5987 does not allow.
	const encoded = encodeURIComponent(clean).replace(
		/['()*]/g,
		(c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`
	);
	return `${inline ? 'inline' : 'attachment'}; filename="${ascii}"; filename*=UTF-8''${encoded}`;
}

export async function uploadFile(options: UploadFileOptions): Promise<UploadedFile> {
	const id = options.id ?? randomUUID();
	const ext = extname(options.filename).toLowerCase();
	const diskName = `${id}${ext}`;
	const filePath = join(UPLOADS_DIR, diskName);
	const mimeType = options.mimeType ?? getMimeType(options.filename);

	await mkdir(UPLOADS_DIR, { recursive: true });
	// `wx` with a caller's id: a file already there under it is a second use of
	// the same id, and refusing beats writing over the first.
	await writeFile(filePath, options.buffer, options.id ? { flag: 'wx' } : undefined);
	// Undone with the row when a later statement fails: without it nothing names
	// these bytes, so no budget counts them and no erasure finds them (SEC-021).
	onRollback(() => unlink(filePath).catch(() => {}));

	try {
		await db.insert(files).values({
			id,
			storage: 'local',
			filename_disk: diskName,
			filename_download: options.filename,
			title: options.title || options.filename,
			type: mimeType,
			// schema is bigint({ mode: "number" }), so pass the raw byte count.
			filesize: options.buffer.length
		});
	} catch (err) {
		// No row, so nothing would ever find these bytes again.
		await unlink(filePath).catch(() => {});
		throw err;
	}

	return {
		id,
		filename_disk: diskName,
		filename_download: options.filename,
		type: mimeType,
		filesize: options.buffer.length
	};
}

export async function deleteFile(fileId: string): Promise<void> {
	const file = await db.query.files.findFirst({
		where: eq(files.id, fileId),
		columns: { filename_disk: true }
	});

	if (file?.filename_disk) {
		try {
			await unlink(join(UPLOADS_DIR, file.filename_disk));
		} catch (err) {
			if ((err as NodeJS.ErrnoException).code !== 'ENOENT') throw err;
		}
	}

	await db
		.delete(files)
		.where(eq(files.id, fileId))
		.catch(() => {});
}

export async function getFile(fileId: string): Promise<Buffer> {
	const file = await db.query.files.findFirst({
		where: eq(files.id, fileId),
		columns: { filename_disk: true }
	});

	if (!file?.filename_disk) {
		throw new Error(`File not found: ${fileId}`);
	}

	return readFile(join(UPLOADS_DIR, file.filename_disk));
}
