/**
 * One profile document.
 *
 *   GET    /api/profile/[id]/documents/[docId]  — read a note's text (notes only)
 *   PATCH  /api/profile/[id]/documents/[docId]  — rewrite a note (notes only)
 *   DELETE /api/profile/[id]/documents/[docId]  — remove it, its extracted files
 *                                                and any blob it was holding
 *
 * GET and PATCH are note-only on purpose. Every other kind is a *record of
 * something that exists elsewhere* — an upload can be uploaded again, a
 * repository re-scanned at its current commit — and editing the extracted text
 * would quietly make the copy disagree with the original it is named after. A
 * note has no original, so it is the one kind where "fix the typo" has to mean
 * editing what is stored.
 */

import { error, json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { dbDirect as db } from '#lib/server/db/index.ts';
import { and, asc, eq } from 'drizzle-orm';
import { profile_document_files, profile_document_projects } from '#lib/server/db/schema.ts';
import { parseIntParam, requireAuth, requireProfileAccess } from '#lib/server/utils/api-helpers.ts';
import { requireCredits } from '#lib/server/billing/require-credits.ts';
import { withDocumentRoom } from '#lib/server/documents/room.ts';
import {
	deriveNoteTitle,
	DocumentExtractError,
	extractNote
} from '#lib/server/documents/extract.ts';
import { replaceNoteContent, setProjectSummary } from '#lib/server/documents/store.ts';
import { summarizeProject } from '#lib/server/documents/summarize.ts';
import { reapFileRefs } from '#lib/server/uploads/reap.ts';

/** The note, or a 404/400 — scoped to the profile so nobody reads another's. */
async function requireNote(docId: number, profileId: number) {
	const row = await db.query.profile_document_projects.findFirst({
		where: and(
			eq(profile_document_projects.id, docId),
			eq(profile_document_projects.profile_id, profileId)
		),
		columns: { id: true, kind: true, title: true, total_bytes: true },
		with: {
			profile_document_files: {
				orderBy: asc(profile_document_files.sort),
				columns: { extracted_text: true }
			}
		}
	});
	if (!row) error(404, 'Document not found');
	if (row.kind !== 'note') error(400, 'Only notes can be edited.');
	return row;
}

export const GET: RequestHandler = async ({ params, locals }) => {
	const user = requireAuth(locals);
	const profileId = parseIntParam(params.id, 'profile');
	const docId = parseIntParam(params.docId, 'document');
	await requireProfileAccess(profileId, user.id);

	const note = await requireNote(docId, profileId);
	return json({
		id: note.id,
		title: note.title,
		text: note.profile_document_files.map((f) => f.extracted_text ?? '').join('\n')
	});
};

export const PATCH: RequestHandler = async ({ params, request, locals }) => {
	const user = requireAuth(locals);
	const profileId = parseIntParam(params.id, 'profile');
	const docId = parseIntParam(params.docId, 'document');
	await requireProfileAccess(profileId, user.id);

	await requireNote(docId, profileId);
	const body = await request.json().catch(() => null);
	const text = typeof body?.text === 'string' ? body.text : '';
	const givenTitle = typeof body?.title === 'string' ? body.title : null;

	let extracted;
	const title = deriveNoteTitle(givenTitle, text);
	try {
		extracted = extractNote({ title, text });
	} catch (err) {
		if (err instanceof DocumentExtractError) error(400, err.message);
		throw err;
	}

	// Affordability floor; the per-token charge happens inside summarizeProject.
	await requireCredits(user.id, 3);

	// Only growth is chargeable against the quota; a shorter note frees space.
	// Against the note as it is by then, or edits at once each claim the same room.
	const growth = async () => {
		const now = await requireNote(docId, profileId);
		return Math.max(0, extracted.totalBytes - now.total_bytes);
	};
	await withDocumentRoom(user.id, growth, 0, () => replaceNoteContent(docId, title, extracted));

	// Re-summarize, best-effort — the edit is saved either way, and stale
	// reference notes are visibly stale next to text that no longer says that.
	let summary: string | null = null;
	let keywords: string[] = [];
	const result = await summarizeProject(profileId, extracted.files).catch(() => null);
	if (result) {
		await setProjectSummary(docId, result.summary, result.keywords);
		summary = result.summary || null;
		keywords = result.keywords;
	}

	return json({ success: true, id: docId, title, summary, keywords });
};

export const DELETE: RequestHandler = async ({ params, locals }) => {
	const user = requireAuth(locals);
	const profileId = parseIntParam(params.id, 'profile');
	const docId = parseIntParam(params.docId, 'document');
	await requireProfileAccess(profileId, user.id);

	const [deleted] = await db
		.delete(profile_document_projects)
		.where(
			and(
				eq(profile_document_projects.id, docId),
				eq(profile_document_projects.profile_id, profileId)
			)
		)
		.returning({
			id: profile_document_projects.id,
			file_id: profile_document_projects.file_id
		});

	if (!deleted) error(404, 'Document not found');

	// Deleting the row does not delete the bytes: the FK cascade cannot reach
	// the disk. `RETURNING` is what makes this possible at all — after the
	// delete there is nothing left to read the file id from, and the reap has
	// to run after it, because a `files` row is only removed once nothing
	// points at it any more.
	if (deleted.file_id) {
		await reapFileRefs({ fileIds: [deleted.file_id], mediaPaths: [] });
	}

	return json({ success: true });
};
