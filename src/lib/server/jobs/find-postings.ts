/**
 * Find the postings in a paste or a file, without extracting or writing
 * anything: the first step of adding jobs by hand
 * (sjs-ops planning/ADD-JOBS-BY-HAND.md).
 *
 * Two doors use it. `/api/jobs/split` answers the add page, which lists what
 * was found for the user to tick, and asks them which column is which when a
 * spreadsheet arrives. `add_jobs` over MCP has nobody to ask, so it takes the
 * columns as guessed (`$lib/job-table.ts`).
 *
 * Structured data skips the split model call:
 * - a spreadsheet (CSV, TSV, XLSX) comes back as its header and rows;
 * - a saved career page, or JSON, with schema.org `JobPosting` blocks comes
 *   back as a posting per block, its stated fields pinned. A page without
 *   such a block is read as text.
 */

import { DocumentExtractError, extractUpload } from '#lib/server/documents/extract.ts';
import { extOf, sniffUploadKind } from '#lib/server/documents/sniff.ts';
import { isTableFile, readTable, TableReadError } from '#lib/server/jobs/read-table.ts';
import {
	jobPostingsInHtml,
	jobPostingsInJson,
	type StructuredPostings
} from '#lib/server/jobs/json-ld-postings.ts';
import { splitPostings, type SplitResult } from '#lib/server/jobs/split-postings.ts';
import type { FoundPosting, FoundTable } from '#lib/found-postings.ts';

/** The same bound the single-posting parse has. About 30 pages of text. */
export const MAX_TEXT_CHARS = 100_000;

/** Why nothing could be found, with the status a web caller answers with. */
export class FindPostingsError extends Error {
	constructor(
		message: string,
		readonly status: 400 | 413 = 400
	) {
		super(message);
		this.name = 'FindPostingsError';
	}
}

export type Found =
	| { how: 'table'; table: FoundTable }
	| { how: 'structured'; postings: FoundPosting[]; dropped: number }
	| {
			how: SplitResult['how'];
			postings: FoundPosting[];
			dropped: number;
			/** The text that was split; for a file, what was read out of it. */
			text: string;
	  };

/** The JobPosting blocks of a saved page or a JSON file, when it has any. */
function structuredPostings(filename: string, bytes: Uint8Array): StructuredPostings | null {
	const ext = extOf(filename);
	if (!['html', 'htm', 'json', 'jsonld'].includes(ext)) return null;
	const text = new TextDecoder('utf-8', { fatal: false }).decode(bytes);
	const found = ext.startsWith('json') ? jobPostingsInJson(text) : jobPostingsInHtml(text);
	return found.postings.length > 0 ? found : null;
}

async function textOfFile(filename: string, bytes: Uint8Array): Promise<string> {
	// Said before it is unpacked, which could be hundreds of MB (SEC-008).
	if (sniffUploadKind(bytes, filename) === 'zip') {
		throw new FindPostingsError('Upload the file itself rather than a ZIP.');
	}
	try {
		const extracted = await extractUpload({ filename, bytes });
		return extracted.files.map((f) => f.text).join('\n\n');
	} catch (err) {
		if (err instanceof DocumentExtractError) throw new FindPostingsError(err.message);
		throw err;
	}
}

/** Cut a text into postings, asking the model when it is long enough to hold several. */
async function splitText(text: string, profileId: number): Promise<Found> {
	const trimmed = text.trim();
	if (!trimmed) throw new FindPostingsError('There is no text in that to read.');
	if (trimmed.length > MAX_TEXT_CHARS) {
		throw new FindPostingsError(
			'That is too long to read in one go. Split it into parts of about 30 pages.',
			413
		);
	}
	const split = await splitPostings(trimmed, profileId);
	return {
		how: split.how,
		dropped: split.dropped,
		postings: split.segments.map((s) => ({ text: s.text, title: s.title })),
		text: trimmed
	};
}

/** The postings in a file: a spreadsheet's rows, a page's JobPosting blocks, or its text cut up. */
export async function findPostingsInFile(
	filename: string,
	bytes: Uint8Array,
	profileId: number
): Promise<Found> {
	if (isTableFile(filename)) {
		try {
			return { how: 'table', table: await readTable(filename, bytes) };
		} catch (err) {
			if (err instanceof TableReadError) throw new FindPostingsError(err.message);
			throw err;
		}
	}
	const structured = structuredPostings(filename, bytes);
	if (structured) return { how: 'structured', ...structured };
	return splitText(await textOfFile(filename, bytes), profileId);
}

/** The postings in pasted text, which may be the source of a career page. */
export async function findPostingsInText(text: string, profileId: number): Promise<Found> {
	if (text.length <= MAX_TEXT_CHARS * 20) {
		const structured = jobPostingsInHtml(text);
		if (structured.postings.length > 0) return { how: 'structured', ...structured };
	}
	return splitText(text, profileId);
}
