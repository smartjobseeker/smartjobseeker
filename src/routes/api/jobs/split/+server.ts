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
 *
 * Structured data skips the split model call (phase 3): a spreadsheet
 * answers `how: 'table'` with its header and rows, and the page asks the
 * user which column is which (`$lib/job-table.ts`) before it makes postings
 * of the rows; a saved career page, or JSON, with schema.org `JobPosting`
 * blocks answers `how: 'structured'`. The reading is
 * `#lib/server/jobs/find-postings.ts`, which `add_jobs` over MCP shares.
 */

import { error, json } from '@sveltejs/kit';
import { consumeUploadQuota, uploadLimitResponse } from '#lib/server/middleware/rate-limit.ts';
import type { RequestHandler } from './$types';
import { requireAuth } from '#lib/server/utils/api-helpers.ts';
import { getSelectedProfileId } from '#lib/server/profile/selected-profile.ts';
import {
	findPostingsInFile,
	findPostingsInText,
	FindPostingsError,
	type Found
} from '#lib/server/jobs/find-postings.ts';

/** A mail with attachments or a long PDF fits; a folder of scans does not. */
const MAX_FILE_BYTES = 15 * 1024 * 1024;

export const POST: RequestHandler = async ({ locals, cookies, request }) => {
	const user = requireAuth(locals);
	const profileId = await getSelectedProfileId(cookies, user.id);
	if (!profileId) error(400, 'No profile selected');

	let found: Found;
	let fromFile = false;
	try {
		const contentType = request.headers.get('content-type') ?? '';
		if (contentType.startsWith('multipart/form-data')) {
			const form = await request.formData();
			const file = form.get('file');
			if (!(file instanceof File) || file.size === 0) error(400, 'No file was sent.');
			const wait = await consumeUploadQuota(user.id);
			if (wait !== null) return uploadLimitResponse(wait);
			if (file.size > MAX_FILE_BYTES) {
				error(413, `That file is over ${MAX_FILE_BYTES / (1024 * 1024)} MB.`);
			}
			found = await findPostingsInFile(
				file.name,
				new Uint8Array(await file.arrayBuffer()),
				profileId
			);
			fromFile = true;
		} else {
			const body = await request.json().catch(() => null);
			found = await findPostingsInText(
				body && typeof body.text === 'string' ? body.text : '',
				profileId
			);
		}
	} catch (err) {
		if (err instanceof FindPostingsError) error(err.status, err.message);
		throw err;
	}

	if (found.how === 'table' || found.how === 'structured') return json(found);
	return json({
		how: found.how,
		dropped: found.dropped,
		postings: found.postings,
		// A file's text, for the page to carry on with when it holds one
		// posting: the whole of it, so a recruiter named only in the signature
		// is still read. A paste is already on the page.
		...(fromFile ? { text: found.text } : {})
	});
};
