/**
 * Reading a document's text on a thread of its own, which the server can stop:
 * after a time, or past a size of its heap. A parser that works on the server's
 * thread holds up every other request for as long as its file makes it.
 *
 * The thread's code is a string, started with `eval`, so that it does not
 * depend on how the caller was bundled: the app build, the dev server, a
 * script under tsx and the tests all start the same thing. It loads its parser
 * from a path that the caller resolved.
 */

import { Worker } from 'node:worker_threads';

export interface ThreadText {
	text: string;
	/** True when a limit ended the reading before the end of the document. */
	truncated: boolean;
}

/** A document that could not be read at all; the message is for the person who sent it. */
export class TextThreadError extends Error {
	constructor(message: string) {
		super(message);
		this.name = 'TextThreadError';
	}
}

/** What the thread's code says to us, with `parentPort.postMessage`. */
type ThreadMessage =
	| { type: 'text'; text: string }
	| { type: 'done'; truncated: boolean }
	| { type: 'error'; message: string };

export interface ThreadJob {
	/** What the document is called in a message: "PDF". */
	kind: string;
	/** The thread's code. It gets `data`, and the document as `workerData.bytes`. */
	source: string;
	bytes: Uint8Array;
	data: Record<string, unknown>;
	/** Wall-clock time the thread gets, in milliseconds. */
	maxMillis: number;
	/** Ceiling on the thread's JavaScript heap, in MB. */
	maxHeapMb: number;
}

/**
 * Documents read at once. Each is a thread with a heap of its own, and the
 * box this runs on is small, so the third waits for one of the first two.
 */
const MAX_CONCURRENT = 2;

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

function read(job: ThreadJob, bytes: Uint8Array): Promise<ThreadText> {
	return new Promise<ThreadText>((resolve, reject) => {
		const parts: string[] = [];
		let settled = false;

		const worker = new Worker(job.source, {
			eval: true,
			workerData: { ...job.data, bytes },
			transferList: [bytes.buffer as ArrayBuffer],
			resourceLimits: { maxOldGenerationSizeMb: job.maxHeapMb }
		});

		const finish = (outcome: ThreadText | TextThreadError) => {
			if (settled) return;
			settled = true;
			clearTimeout(timer);
			void worker.terminate();
			if (outcome instanceof TextThreadError) reject(outcome);
			else resolve(outcome);
		};

		/** A limit ended the reading: keep what there is, or say why there is nothing. */
		const cutShort = (why: string) => {
			if (parts.length > 0) finish({ text: parts.join(''), truncated: true });
			else finish(new TextThreadError(why));
		};

		const timer = setTimeout(
			() => cutShort(`The ${job.kind} took too long to read.`),
			job.maxMillis
		);

		worker.on('message', (message: ThreadMessage) => {
			if (message.type === 'text') parts.push(message.text);
			else if (message.type === 'done') {
				finish({ text: parts.join(''), truncated: message.truncated });
			} else finish(new TextThreadError(message.message));
		});
		worker.on('error', (err: NodeJS.ErrnoException) => {
			if (err.code === 'ERR_WORKER_OUT_OF_MEMORY') {
				cutShort(`The ${job.kind} needs more memory to read than a document may take.`);
			} else finish(new TextThreadError(`The ${job.kind} could not be read.`));
		});
		worker.on('exit', () => cutShort(`The ${job.kind} could not be read.`));
	});
}

/**
 * Read a document's text. Throws `TextThreadError` when nothing could be read;
 * one that passed a limit comes back with `truncated` set.
 */
export async function readOnThread(job: ThreadJob): Promise<ThreadText> {
	// A copy, because the bytes are moved to the thread and the caller may
	// still hold the buffer (the upload routes store it after reading it).
	const bytes = new Uint8Array(job.bytes);
	await takeSlot();
	try {
		return await read(job, bytes);
	} finally {
		releaseSlot();
	}
}
