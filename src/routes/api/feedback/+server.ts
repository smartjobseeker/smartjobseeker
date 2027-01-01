import { json, error, isHttpError } from '@sveltejs/kit';
import { consumeUploadQuota, uploadLimitResponse } from '#lib/server/middleware/rate-limit.ts';
import type { RequestHandler } from './$types';
import { dbDirect as db } from '#lib/server/db/index.ts';
import { user_feedback, user_feedback_files } from '#lib/server/db/schema.ts';
import { uploadFile } from '#lib/server/files.ts';
import { requireStorageQuota } from '#lib/server/billing/require-storage-quota.ts';
import { notifySupportTeam } from '#lib/server/support/notify.ts';
import { FEEDBACK_TOO_LONG, MAX_FEEDBACK_CHARS } from '#lib/server/support/limits.ts';
import { Buffer } from 'buffer';

export const POST: RequestHandler = async ({ request, locals }) => {
	const user = locals.user;
	if (!user) error(401, 'Not authenticated');

	const formData = await request.formData();
	const message = (formData.get('message') as string)?.trim();
	if (!message) error(400, 'Message is required');
	if (message.length > MAX_FEEDBACK_CHARS) error(400, FEEDBACK_TOO_LONG);

	// Counted before the feedback row, so a refusal leaves nothing half-saved.
	const files = (formData.getAll('files') as File[]).slice(0, 5);
	const attached = files.filter((f) => f instanceof File && f.size > 0).length;
	const wait = await consumeUploadQuota(user.id, attached);
	if (wait !== null) return uploadLimitResponse(wait);

	// Screenshots count against storage like any file. Only attachments are
	// checked, so a full account can still write in, which is when it most
	// needs to: the refusal says to send the message without them.
	const attachedBytes = files
		.filter((f) => f instanceof File && f.size > 0 && f.size <= 10 * 1024 * 1024)
		.reduce((sum, f) => sum + f.size, 0);
	if (attachedBytes > 0) {
		try {
			await requireStorageQuota(user.id, attachedBytes);
		} catch (err) {
			if (isHttpError(err)) {
				error(err.status, `${err.body.message} You can still send your message without the files.`);
			}
			throw err;
		}
	}

	const category = (formData.get('category') as string) || 'other';
	const pageUrl = (formData.get('page_url') as string)?.slice(0, 1000) || null;
	const profileId = formData.get('profile_id')
		? parseInt(formData.get('profile_id') as string)
		: null;

	const [feedback] = await db
		.insert(user_feedback)
		.values({
			user_id: user.id,
			profile_id: profileId,
			category,
			message,
			page_url: pageUrl,
			date_created: new Date(),
			last_message_at: new Date()
		})
		.returning();

	// Handle file attachments (up to 5 files, 10MB each)
	for (const file of files) {
		if (!file || file.size === 0) continue;
		if (file.size > 10 * 1024 * 1024) continue;

		const arrayBuffer = await file.arrayBuffer();
		const buffer = Buffer.from(arrayBuffer);

		const uploaded = await uploadFile({
			filename: file.name,
			buffer,
			title: `Feedback #${feedback.id} - ${file.name}`
		});

		await db.insert(user_feedback_files).values({
			user_feedback_id: feedback.id,
			file_id: uploaded.id
		});
	}

	await notifySupportTeam(feedback.id, 'new', 'app');

	return json({ success: true, id: feedback.id });
};
