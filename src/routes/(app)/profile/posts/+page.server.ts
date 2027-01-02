/**
 * Portfolio Blog: the blog on the portfolio site, drafts and published alike.
 *
 * A post is the applicant's own writing about their work, published as a
 * section of the portfolio for the people who open its link, and read by the
 * writing features as evidence in their words. See planning/BLOG.md in
 * sjs-ops and server/posts/posts.ts.
 */

import type { Actions, PageServerLoad } from './$types';
import { fail, redirect } from '@sveltejs/kit';
import { getSelectedProfileId } from '../utils';
import { createPost, listProfilePosts, PostError } from '#lib/server/posts/posts.ts';
import { dbDirect as db } from '#lib/server/db/index.ts';
import { profiles } from '#lib/server/db/schema.ts';
import { eq } from 'drizzle-orm';

export const load: PageServerLoad = async ({ parent }) => {
	const layoutData = await parent();
	if (!layoutData.selectedProfile) redirect(302, '/home');
	const profileId = layoutData.selectedProfile.id;

	const [rows, profile] = await Promise.all([
		listProfilePosts(profileId),
		db.query.profiles.findFirst({
			where: eq(profiles.id, profileId),
			columns: { slug: true, public_portfolio_theme_id: true, public_portfolio_version_id: true }
		})
	]);

	return {
		posts: rows.map((p) => ({
			id: p.id,
			title: p.title,
			slug: p.slug,
			summary: p.summary,
			status: p.status,
			featured: p.featured,
			takenDown: !!p.takedown_reason,
			publishedAt: p.published_at,
			updatedAt: p.date_updated
		})),
		portfolioPublished:
			!!profile?.public_portfolio_theme_id && !!profile?.public_portfolio_version_id,
		profileSlug: profile?.slug ?? String(profileId)
	};
};

export const actions: Actions = {
	/** Start a draft and open it. */
	create: async ({ request, locals, cookies }) => {
		const user = locals.user;
		if (!user) redirect(302, '/login');
		const profileId = await getSelectedProfileId(cookies, user.id);
		if (!profileId) return fail(400, { error: 'Choose a profile first.' });

		const form = await request.formData();
		const title = (form.get('title') as string | null)?.trim() || 'New post';
		let id: number;
		try {
			id = (await createPost({ profileId, title })).id;
		} catch (e) {
			if (e instanceof PostError) return fail(e.status, { error: e.message });
			throw e;
		}
		redirect(303, `/profile/posts/${id}`);
	}
};
