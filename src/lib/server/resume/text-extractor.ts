/**
 * Text extraction from various file formats
 * Supports PDF, DOCX, and HTML files
 *
 * Every file here comes from outside, so each format is read inside limits of
 * its own: a PDF on a thread that can be stopped (`pdf-text.ts`), a DOCX on one
 * too, after its archive has been measured (`assertDocxWithinLimits`), and HTML
 * in one pass (`html/to-text.ts`).
 */

import { createRequire } from 'node:module';
import JSZip from 'jszip';
import { htmlToPlainText } from '../html/to-text';
import { declaredSize, measureEntry } from '../utils/zip-inflate';
import { extractPdfText } from './pdf-text';
import { readOnThread, type ThreadText } from './text-thread';

const SUPPORTED_MIME_TYPES = [
	'application/pdf',
	'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
	'text/html'
] as const;

type SupportedMimeType = (typeof SUPPORTED_MIME_TYPES)[number];

/**
 * Check if a MIME type is supported for text extraction
 */
export function isSupportedMimeType(mimeType: string): boolean {
	return SUPPORTED_MIME_TYPES.includes(mimeType as SupportedMimeType);
}

/**
 * Get human-readable format name from MIME type
 */
export function getFormatName(mimeType: string): string {
	switch (mimeType) {
		case 'application/pdf':
			return 'PDF';
		case 'application/vnd.openxmlformats-officedocument.wordprocessingml.document':
			return 'DOCX';
		case 'text/html':
			return 'HTML';
		default:
			return 'Unknown';
	}
}

/** What a DOCX may unpack to in all, and in the XML parts that are parsed. */
export const DOCX_MAX_INFLATED_BYTES = 256 * 1024 * 1024;
export const DOCX_MAX_XML_BYTES = 64 * 1024 * 1024;
const DOCX_MAX_ENTRIES = 10_000;

/**
 * Refuse a DOCX that unpacks to more than a document holds.
 *
 * A DOCX is a ZIP, and mammoth inflates its XML parts whole and builds a tree
 * from them: a 290 KB file unpacked to 100 MB of XML and took a gigabyte, and
 * nothing stopped a larger one. So the archive is measured first, on the sizes
 * it declares and then, since those are its own word, by inflating each entry
 * against its declared size without keeping the bytes.
 */
export async function assertDocxWithinLimits(buffer: Buffer): Promise<void> {
	let zip: JSZip;
	try {
		zip = await JSZip.loadAsync(buffer);
	} catch {
		throw new Error('The DOCX file is damaged and could not be opened.');
	}
	const files = Object.values(zip.files).filter((file) => !file.dir);
	const tooLarge = () => new Error('The DOCX file unpacks to more than a document may hold.');
	if (files.length > DOCX_MAX_ENTRIES) throw tooLarge();

	let total = 0;
	let xml = 0;
	for (const file of files) {
		const declared = declaredSize(file);
		if (declared === null) throw new Error('The DOCX file is damaged and could not be opened.');
		total += declared;
		if (/\.(xml|rels)$/i.test(file.name)) xml += declared;
		if (total > DOCX_MAX_INFLATED_BYTES || xml > DOCX_MAX_XML_BYTES) throw tooLarge();
	}
	for (const file of files) {
		try {
			await measureEntry(file, declaredSize(file) ?? 0);
		} catch {
			throw new Error('The DOCX file is damaged and could not be opened.');
		}
	}
}

export const DEFAULT_DOCX_LIMITS = { maxMillis: 30_000, maxHeapMb: 512 };

const DOCX_THREAD_SOURCE = `
const { parentPort, workerData } = require('node:worker_threads');
require(workerData.entry)
	.extractRawText({ buffer: Buffer.from(workerData.bytes) })
	.then(
		({ value }) => {
			parentPort.postMessage({ type: 'text', text: value });
			parentPort.postMessage({ type: 'done', truncated: false });
		},
		(err) => parentPort.postMessage({ type: 'error', message: String((err && err.message) || err) })
	);
`;

/**
 * Text of a DOCX. mammoth builds a tree of all its XML, which within the size
 * limits above can still take seconds and hundreds of MB (SEC-008).
 */
export async function extractDocxText(
	buffer: Buffer,
	limits = DEFAULT_DOCX_LIMITS
): Promise<ThreadText> {
	await assertDocxWithinLimits(buffer);
	return await readOnThread({
		kind: 'DOCX',
		source: DOCX_THREAD_SOURCE,
		bytes: buffer,
		data: { entry: createRequire(import.meta.url).resolve('mammoth') },
		...limits
	});
}

/** Elements whose end is the end of a line of text. */
const HTML_LINE_ENDING_TAGS: ReadonlySet<string> = new Set([
	'p',
	'div',
	'h1',
	'h2',
	'h3',
	'h4',
	'h5',
	'h6',
	'li',
	'tr',
	'pre'
]);

/**
 * Extract text from HTML content
 */
function extractFromHtml(buffer: Buffer): string {
	return htmlToPlainText(buffer.toString('utf-8'), {
		lineEndingTags: HTML_LINE_ENDING_TAGS,
		tagReplacement: ' '
	})
		.replace(/[ \t]+/g, ' ')
		.replace(/\n\s*\n/g, '\n\n')
		.trim();
}

/** Text as extracted, and whether a limit ended the reading early. */
export interface ExtractedText {
	text: string;
	truncated: boolean;
}

/**
 * Extract text from a file buffer based on its MIME type, saying whether the
 * file was read to its end. Only a PDF can come back cut short: past the page,
 * character or time limit it keeps the pages read so far.
 * @throws Error if the MIME type is not supported or extraction fails
 */
export async function extractTextWithStatus(
	buffer: Buffer,
	mimeType: string
): Promise<ExtractedText> {
	if (!isSupportedMimeType(mimeType)) {
		throw new Error(`Unsupported file type: ${mimeType}. Supported formats: PDF, DOCX, HTML`);
	}

	let text: string;
	let truncated = false;

	switch (mimeType) {
		case 'application/pdf':
			({ text, truncated } = await extractPdfText(buffer));
			break;
		case 'application/vnd.openxmlformats-officedocument.wordprocessingml.document':
			({ text, truncated } = await extractDocxText(buffer));
			break;
		case 'text/html':
			text = extractFromHtml(buffer);
			break;
		default:
			throw new Error(`Unsupported file type: ${mimeType}`);
	}

	// PostgreSQL refuses a NUL in text, and a PDF's text layer can hold one.
	// eslint-disable-next-line no-control-regex -- matching the control char is the point
	text = text.replace(/\u0000/g, '').trim();
	if (text.length === 0) {
		throw new Error(`No text could be extracted from the ${getFormatName(mimeType)} file`);
	}

	return { text, truncated };
}

/**
 * Extract text from a file buffer based on its MIME type
 * @throws Error if the MIME type is not supported or extraction fails
 */
export async function extractTextFromFile(buffer: Buffer, mimeType: string): Promise<string> {
	return (await extractTextWithStatus(buffer, mimeType)).text;
}
