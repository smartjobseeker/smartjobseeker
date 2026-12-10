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
 * The thread's code is a string, started with `eval`, so that it does not
 * depend on how the caller was bundled: the app build, the dev server, a
 * script under tsx and the tests all start the same thing. It loads pdf-parse
 * from the path resolved here.
 */

import { createRequire } from 'node:module';
import { Worker } from 'node:worker_threads';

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

export interface PdfText {
	text: string;
	/** True when a limit ended the reading before the last page. */
	truncated: boolean;
}

/** A PDF that could not be read at all; the message is for the person who sent it. */
export class PdfTextError extends Error {
	constructor(message: string) {
		super(message);
		this.name = 'PdfTextError';
	}
}

/** Pages per call into pdf-parse, and so how often the limits are looked at. */
const PAGES_PER_BATCH = 20;

/**
 * Documents read at once. Each is a thread with a heap of its own, and the
 * box this runs on is small, so the third waits for one of the first two.
 */
const MAX_CONCURRENT = 2;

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

type WorkerMessage =
	| { type: 'text'; text: string }
	| { type: 'done'; truncated: boolean }
	| { type: 'error'; message: string };

let pdfParseEntry: string | null = null;

/** Where pdf-parse's CommonJS build is, found once. */
function resolvePdfParse(): string {
	pdfParseEntry ??= createRequire(import.meta.url).resolve('pdf-parse');
	return pdfParseEntry;
}

let running = 0;
const waiting: (() => void)[] = [];

async function takeSlot(): Promise<void> {
	if (running < MAX_CONCURRENT) {
		running++;
		return;
	}
	// The slot is handed over by `releaseSlot`, so `running` stays as it is.
	await new Promise<void>((resolve) => waiting.push(resolve));
}

function releaseSlot(): void {
	const next = waiting.shift();
	if (next) next();
	else running--;
}

function readInWorker(bytes: Uint8Array, limits: PdfTextLimits): Promise<PdfText> {
	return new Promise<PdfText>((resolve, reject) => {
		const parts: string[] = [];
		let settled = false;

		const worker = new Worker(WORKER_SOURCE, {
			eval: true,
			workerData: {
				entry: resolvePdfParse(),
				bytes,
				maxPages: limits.maxPages,
				maxChars: limits.maxChars,
				batch: PAGES_PER_BATCH
			},
			transferList: [bytes.buffer as ArrayBuffer],
			resourceLimits: { maxOldGenerationSizeMb: limits.maxHeapMb }
		});

		const finish = (outcome: PdfText | PdfTextError) => {
			if (settled) return;
			settled = true;
			clearTimeout(timer);
			void worker.terminate();
			if (outcome instanceof PdfTextError) reject(outcome);
			else resolve(outcome);
		};

		/** A limit ended the reading: keep what there is, or say why there is nothing. */
		const cutShort = (why: string) => {
			if (parts.length > 0) finish({ text: parts.join(''), truncated: true });
			else finish(new PdfTextError(why));
		};

		const timer = setTimeout(() => cutShort('The PDF took too long to read.'), limits.maxMillis);

		worker.on('message', (message: WorkerMessage) => {
			if (message.type === 'text') parts.push(message.text);
			else if (message.type === 'done') {
				finish({ text: parts.join(''), truncated: message.truncated });
			} else finish(new PdfTextError(message.message));
		});
		worker.on('error', (err: NodeJS.ErrnoException) => {
			if (err.code === 'ERR_WORKER_OUT_OF_MEMORY') {
				cutShort('The PDF needs more memory to read than a document may take.');
			} else finish(new PdfTextError('The PDF could not be read.'));
		});
		worker.on('exit', () => cutShort('The PDF could not be read.'));
	});
}

/**
 * Read a PDF's text. Throws `PdfTextError` when nothing could be read; a
 * document that passed a limit comes back with `truncated` set.
 */
export async function extractPdfText(
	buffer: Uint8Array,
	limits: PdfTextLimits = DEFAULT_PDF_LIMITS
): Promise<PdfText> {
	// A copy, because the bytes are moved to the thread and the caller may
	// still hold the buffer (the upload routes store it after reading it).
	const bytes = new Uint8Array(buffer);
	await takeSlot();
	try {
		return await readInWorker(bytes, limits);
	} finally {
		releaseSlot();
	}
}
