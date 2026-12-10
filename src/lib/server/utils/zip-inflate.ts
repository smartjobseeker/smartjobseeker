/**
 * Reading one entry of a ZIP without trusting the size it declares.
 *
 * JSZip's `file.async()` inflates a whole entry into memory and only then
 * compares its length with the declared one. An archive whose header says
 * "10 bytes" over 300 MB of compressed zeros is therefore inflated in full
 * before anything objects: a 306 KB upload took 300 MB that way, past a
 * 25 MB cap that looked at the declared size alone.
 *
 * These read the entry as a stream and stop at a ceiling the caller sets.
 */

import type JSZip from 'jszip';

/** Thrown when an entry holds more than the ceiling it was read against. */
export class InflateLimitError extends Error {
	constructor(readonly limit: number) {
		super(`ZIP entry is larger than ${limit} bytes`);
		this.name = 'InflateLimitError';
	}
}

/** The size an entry declares, which JSZip keeps on its internal data object. */
export function declaredSize(file: JSZip.JSZipObject): number | null {
	const data = (file as unknown as { _data?: { uncompressedSize?: number } })._data;
	return typeof data?.uncompressedSize === 'number' ? data.uncompressedSize : null;
}

function inflate(
	file: JSZip.JSZipObject,
	maxBytes: number,
	keep: boolean
): Promise<{ size: number; chunks: Buffer[] }> {
	return new Promise((resolve, reject) => {
		const chunks: Buffer[] = [];
		let size = 0;
		const stream = file.nodeStream('nodebuffer');
		stream.on('data', (chunk: Buffer) => {
			size += chunk.length;
			if (size > maxBytes) {
				// Paused with nobody listening, the stream stops asking JSZip for
				// more, so the rest of the entry is never inflated.
				stream.pause();
				stream.removeAllListeners('data');
				reject(new InflateLimitError(maxBytes));
				return;
			}
			if (keep) chunks.push(chunk);
		});
		stream.on('error', reject);
		stream.on('end', () => resolve({ size, chunks }));
	});
}

/**
 * The entry's bytes. Rejects with `InflateLimitError` as soon as more than
 * `maxBytes` have come out, and with JSZip's own error for a damaged entry.
 */
export async function inflateEntry(file: JSZip.JSZipObject, maxBytes: number): Promise<Buffer> {
	const { size, chunks } = await inflate(file, maxBytes, true);
	return Buffer.concat(chunks, size);
}

/** The entry's real size, read without keeping the bytes. Rejects like `inflateEntry`. */
export async function measureEntry(file: JSZip.JSZipObject, maxBytes: number): Promise<number> {
	return (await inflate(file, maxBytes, false)).size;
}
