/**
 * The storage budget as a form-action refusal, for the same reason as
 * `profileQuotaFailure`: a thrown 403 replaces the page with the error page,
 * while the forms here show `form.error` beside the field.
 *
 * A file of its own, apart from `storage-room.ts`, because that one is reached
 * from the assistant's tools in the worker, which has no SvelteKit.
 */
import { fail, isHttpError, type ActionFailure } from '@sveltejs/kit';
import { requireStorageQuota } from '#lib/server/billing/require-storage-quota.ts';

export async function storageQuotaFailure(
	userId: string,
	bytes: number
): Promise<ActionFailure<{ error: string }> | null> {
	try {
		await requireStorageQuota(userId, bytes);
		return null;
	} catch (e) {
		if (isHttpError(e)) return fail(e.status, { error: e.body.message });
		throw e;
	}
}
