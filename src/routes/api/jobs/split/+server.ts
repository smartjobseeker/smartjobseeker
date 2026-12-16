/**
 * Find the postings in a paste or an uploaded file, without extracting or
 * writing anything: step 2 of adding jobs by hand
 * (sjs-ops planning/ADD-JOBS-BY-HAND.md).
 *
 * Takes JSON `{ text }` or a multipart form with one `file` (PDF, DOCX, a
 * mail, text, HTML), read by the document extractor the profile documents
 * use. Answers with the postings as cut from the text, which the add page
 * then sends one by one to /api/jobs/parse-description and shows as a list
 * to review. Nothing is stored here: a file's bytes are read and dropped.
 */

import { error, json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { requireAuth } from '#lib/server/utils/api-helpers.ts';
import { getSelectedProfileId } from '#lib/server/profile/selected-profile.ts';
import { splitPostings } from '#lib/server/jobs/split-postings.ts';
import { DocumentExtractError, extractUpload } from '#lib/server/documents/extract.ts';

/** The same bound the single-posting parse has. About 30 pages of text. */
const MAX_TEXT_CHARS = 100_000;

/** A mail with attachments or a long PDF fits; a folder of scans does not. */
const MAX_FILE_BYTES = 15 * 1024 * 1024;

async function textOfFile(file: File): Promise<string> {
	if (file.size > MAX_FILE_BYTES) {
		error(413, `That file is over ${MAX_FILE_BYTES / (1024 * 1024)} MB.`);
	}
	try {
		const extracted = await extractUpload({
			filename: file.name,
			bytes: new Uint8Array(await file.arrayBuffer())
		});
		if (extracted.kind === 'archive') {
			error(400, 'Upload the file itself rather than a ZIP.');
		}
		return extracted.files.map((f) => f.text).join('\n\n');
	} catch (err) {
		if (err instanceof DocumentExtractError) error(400, err.message);
		throw err;
	}
}

export const POST: RequestHandler = async ({ locals, cookies, request }) => {
	const user = requireAuth(locals);
	const profileId = await getSelectedProfileId(cookies, user.id);
	if (!profileId) error(400, 'No profile selected');

	let text: string;
	let fromFile = false;
	const contentType = request.headers.get('content-type') ?? '';
	if (contentType.startsWith('multipart/form-data')) {
		const form = await request.formData();
		const file = form.get('file');
		if (!(file instanceof File) || file.size === 0) error(400, 'No file was sent.');
		text = await textOfFile(file);
		fromFile = true;
	} else {
		const body = await request.json().catch(() => null);
		text = body && typeof body.text === 'string' ? body.text : '';
	}

	text = text.trim();
	if (!text) error(400, 'There is no text in that to read.');
	if (text.length > MAX_TEXT_CHARS) {
		error(413, 'That is too long to read in one go. Split it into parts of about 30 pages.');
	}

	const split = await splitPostings(text, profileId);
	return json({
		how: split.how,
		dropped: split.dropped,
		postings: split.segments.map((s) => ({ text: s.text, title: s.title })),
		// A file's text, for the page to carry on with when it holds one
		// posting: the whole of it, so a recruiter named only in the signature
		// is still read. A paste is already on the page.
		...(fromFile ? { text } : {})
	});
};
