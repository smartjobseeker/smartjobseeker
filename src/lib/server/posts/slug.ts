/**
 * A post's address: what `slugify` makes of a title, and one that is free on
 * the profile.
 *
 * Kept apart from posts.ts so the import code can make addresses without
 * loading the version engine behind the editor.
 */

import { and, eq, ne } from 'drizzle-orm';
import { dbDirect as db } from '#lib/server/db/index.ts';
import { posts } from '#lib/server/db/schema.ts';

/** Longest slug an address takes. */
export const POST_SLUG_MAX = 80;

/**
 * A title as an address: lowercase ASCII words joined by hyphens.
 *
 * Accents are folded rather than dropped ("Café" → "cafe"), anything else
 * that is not a letter or digit separates words. Empty when nothing is left,
 * which the caller turns into a fallback. Pure.
 */
export function slugify(text: string): string {
	return text
		.normalize('NFKD')
		.replace(/[̀-ͯ]/g, '')
		.toLowerCase()
		.replace(/[^a-z0-9]+/g, '-')
		.replace(/^-+|-+$/g, '')
		.slice(0, POST_SLUG_MAX)
		.replace(/-+$/g, '');
}

/** Whether a slug is one `slugify` could have written. Pure. */
export function isValidSlug(slug: string): boolean {
	return slug.length > 0 && slug.length <= POST_SLUG_MAX && /^[a-z0-9]+(-[a-z0-9]+)*$/.test(slug);
}

/** A slug free on this profile: the base, or the base with a number after it. */
export async function freeSlug(
	profileId: number,
	base: string,
	exceptPostId?: number
): Promise<string> {
	const root = slugify(base) || 'post';
	for (let n = 1; n < 1000; n++) {
		const candidate = n === 1 ? root : `${root.slice(0, POST_SLUG_MAX - 4)}-${n}`;
		const taken = await db.query.posts.findFirst({
			where: and(
				eq(posts.profile_id, profileId),
				eq(posts.slug, candidate),
				...(exceptPostId ? [ne(posts.id, exceptPostId)] : [])
			),
			columns: { id: true }
		});
		if (!taken) return candidate;
	}
	throw new Error('Could not find a free address for this post.');
}
