/**
 * Text of a PDF, read on a thread of its own and inside fixed limits.
 *
 * pdf.js does its work in promise callbacks, so while it reads a document on
 * the server's own thread nothing else runs: no other request, no timer. A
 * 156 KB file of a thousand pages that all draw the same content held the
 * server for six seconds, and such a file can be made as slow as its author
 * likes, because what a page draws is compressed and may be shared between
 * pages: 630 KB gave 35 MB of text in 28 seconds.
 *
 * So the reading happens in a worker thread, which the server can stop. Three
 * limits apply, and a document past one of them keeps what was read up to
 * there and is marked as cut short:
 *
 * - pages and characters, counted between batches of pages;
 * - time, by ending the thread, which is the only limit that also holds for
 *   one page that never finishes;
 * - memory, as a ceiling on the thread's heap.
 *
 * The thread itself is `text-thread.ts`, which a DOCX is read on as well.
 */

import { createRequire } from 'node:module';
import { readOnThread, type ThreadText } from './text-thread';

export interface PdfTextLimits {
	/** Pages read before the rest is left out. */
	maxPages: number;
	/** Characters of text kept before the rest is left out. */
	maxChars: number;
	/** Wall-clock time the thread gets, in milliseconds. */
	maxMillis: number;
	/** Ceiling on the thread's JavaScript heap, in MB. */
	maxHeapMb: number;
}

export const DEFAULT_PDF_LIMITS: PdfTextLimits = {
	maxPages: 1500,
	maxChars: 3_000_000,
	maxMillis: 30_000,
	maxHeapMb: 512
};

/** Pages per call into pdf-parse, and so how often the limits are looked at. */
const PAGES_PER_BATCH = 20;

const WORKER_SOURCE = `
const { parentPort, workerData } = require('node:worker_threads');
(async () => {
	const { PDFParse } = require(workerData.entry);
	const { bytes, maxPages, maxChars, batch } = workerData;
	const parser = new PDFParse({ data: bytes });
	let total = 1;
	let chars = 0;
	let truncated = false;
	for (let first = 1; first <= total; first += batch) {
		if (first > maxPages) {
			truncated = true;
			break;
		}
		const last = Math.min(first + batch - 1, maxPages);
		const result = await parser.getText({ first, last });
		total = result.total;
		let text = result.text;
		if (chars + text.length > maxChars) {
			text = text.slice(0, maxChars - chars);
			truncated = true;
		}
		chars += text.length;
		parentPort.postMessage({ type: 'text', text });
		if (truncated) break;
	}
	parentPort.postMessage({ type: 'done', truncated });
})().catch((err) => {
	parentPort.postMessage({ type: 'error', message: String((err && err.message) || err) });
});
`;

let pdfParseEntry: string | null = null;

/** Where pdf-parse's CommonJS build is, found once. */
function resolvePdfParse(): string {
	pdfParseEntry ??= createRequire(import.meta.url).resolve('pdf-parse');
	return pdfParseEntry;
}

/**
 * Read a PDF's text. Throws `TextThreadError` when nothing could be read; a
 * document that passed a limit comes back with `truncated` set.
 */
export async function extractPdfText(
	buffer: Uint8Array,
	limits: PdfTextLimits = DEFAULT_PDF_LIMITS
): Promise<ThreadText> {
	return await readOnThread({
		kind: 'PDF',
		source: WORKER_SOURCE,
		bytes: buffer,
		data: {
			entry: resolvePdfParse(),
			maxPages: limits.maxPages,
			maxChars: limits.maxChars,
			batch: PAGES_PER_BATCH
		},
		maxMillis: limits.maxMillis,
		maxHeapMb: limits.maxHeapMb
	});
}
