import { json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { dbDirect as db } from '#lib/server/db/index.ts';
import { eq } from 'drizzle-orm';
import { posts, profiles } from '#lib/server/db/schema.ts';
import { parseIntParam, requireAuth } from '#lib/server/utils/api-helpers.ts';
import { parseBody, postGenerateSchema } from '#lib/server/validation/api-schemas.ts';
import { generateProfilePost } from '#lib/server/ai-chat/profile-post.ts';
import { trackGeneration } from '#lib/server/ai-chat/ai-generation-status.ts';
import { requireCredits } from '#lib/server/billing/require-credits.ts';

export const POST: RequestHandler = async ({ params, request, locals }) => {
	const user = requireAuth(locals);
	const postId = parseIntParam(params.id, 'post');

	// Ownership: post -> profile -> user.
	const post = await db.query.posts.findFirst({
		where: eq(posts.id, postId),
		columns: { id: true, profile_id: true }
	});
	const profile = post
		? await db.query.profiles.findFirst({
				where: eq(profiles.id, post.profile_id),
				columns: { user_id: true }
			})
		: null;
	if (!post || profile?.user_id !== user.id) {
		return json({ success: false, message: 'Post not found' }, { status: 404 });
	}

	const { mode, instructions } = parseBody(
		postGenerateSchema,
		await request.json().catch(() => ({}))
	);

	await requireCredits(user.id, 5);

	const result = await trackGeneration('post', postId, mode, () =>
		generateProfilePost(postId, { mode, instructions })
	);
	if (!result.success) return json(result, { status: 422 });
	return json(result);
};
