import type { RequestHandler } from './$types';
import { error } from '@sveltejs/kit';
import { dbDirect as db } from '#lib/server/db/index.ts';
import { eq, and } from 'drizzle-orm';
import { user_feedback_files, files } from '#lib/server/db/schema.ts';
import { contentDisposition, getFile } from '#lib/server/files.ts';

export const GET: RequestHandler = async ({ url, locals }) => {
	const user = locals.user;
	if (!user?.is_admin) error(403, 'Forbidden');

	const fileId = url.searchParams.get('fileId');
	if (!fileId) error(400, 'File ID required');

	const feedbackId = parseInt(url.searchParams.get('feedbackId') || '');
	if (isNaN(feedbackId)) error(400, 'Feedback ID required');

	// Verify file belongs to this feedback entry
	const link = await db.query.user_feedback_files.findFirst({
		where: and(
			eq(user_feedback_files.user_feedback_id, feedbackId),
			eq(user_feedback_files.file_id, fileId)
		)
	});
	if (!link) error(403, 'File not associated with this feedback');

	const fileMeta = await db.query.files.findFirst({
		where: eq(files.id, fileId),
		columns: { filename_download: true, type: true }
	});

	const buffer = await getFile(fileId);

	return new Response(new Uint8Array(buffer), {
		headers: {
			'Content-Type': fileMeta?.type || 'application/octet-stream',
			'Content-Disposition': contentDisposition(fileMeta?.filename_download)
		}
	});
};
