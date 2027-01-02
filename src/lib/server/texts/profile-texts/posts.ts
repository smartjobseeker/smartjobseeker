/**
 * Posts.
 */
import { db } from '#lib/server/db/index.ts';
import { and, desc, eq } from 'drizzle-orm';
import { posts } from '#lib/server/db/schema.ts';
import { POST_VERSIONS } from '#lib/server/ai-chat/entity-versions.ts';
import { touchProfile } from '#lib/server/profile/touch-profile.ts';
import { createPost } from '#lib/server/posts/posts.ts';
import { type CreatableKindDef, TITLE_MAX } from './types';

const NEWEST_POSTS = [desc(posts.id)];

function postRow(row: { id: number; title: string; content: string | null; status: string }) {
	return {
		id: row.id,
		// The status rides on the label: an agent asked about "my blog" needs to
		// tell a published post from a draft without a second read.
		label: row.status === 'published' ? row.title : `${row.title} (${row.status})`,
		applicationId: null,
		committed: row.content,
		path: `/profile/posts/${row.id}`
	};
}

export const postKind: CreatableKindDef = {
	kind: 'post',
	noun: 'post',
	collection: { name: 'Portfolio Blog', path: '/profile/posts' },
	versions: POST_VERSIONS,
	list: async (profileId, opts) => {
		const rows = await db.query.posts.findMany({
			where: eq(posts.profile_id, profileId),
			columns: { id: true, title: true, content: true, status: true },
			orderBy: NEWEST_POSTS,
			limit: opts.limit
		});
		return rows.map(postRow);
	},
	read: async (id, profileId) => {
		const row = await db.query.posts.findFirst({
			where: and(eq(posts.id, id), eq(posts.profile_id, profileId)),
			columns: {
				id: true,
				title: true,
				content: true,
				status: true,
				published_at: true,
				summary: true,
				cover_id: true,
				canonical_url: true,
				indexable: true,
				featured: true
			}
		});
		if (!row) return null;
		// A create sets none of these. `published_at` stays after an unpublish.
		const workedOn =
			row.status !== 'draft' ||
			!!row.published_at ||
			!!row.summary ||
			!!row.cover_id ||
			!!row.canonical_url ||
			row.indexable ||
			row.featured;
		return { ...postRow(row), workedOn };
	},
	create: {
		owner: 'profile',
		field: 'post_title',
		decides: 'title',
		maxLength: TITLE_MAX,
		examples: ['What a golden set taught me', 'Why I left a stable job'],
		insert: async (profileId, title) => {
			// The posts module makes the address and checks the title; a draft
			// starts empty like every create here.
			const row = await createPost({ profileId, title });
			return postRow(row);
		},
		remove: async (id, profileId) => {
			await db.delete(posts).where(and(eq(posts.id, id), eq(posts.profile_id, profileId)));
			await touchProfile(profileId, { printed: false });
		}
	},
	setText: async (id, profileId, content) => {
		await db
			.update(posts)
			.set({ content, date_updated: new Date() })
			.where(and(eq(posts.id, id), eq(posts.profile_id, profileId)));
		await touchProfile(profileId, { printed: false });
	}
};
