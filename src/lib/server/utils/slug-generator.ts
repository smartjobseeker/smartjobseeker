import { randomBytes } from 'node:crypto';
import { dbDirect as db } from '#lib/server/db/index.ts';
import { eq, and, ne } from 'drizzle-orm';
import { profiles } from '#lib/server/db/schema.ts';
import { slugChangeRateLimiter } from '#lib/server/middleware/rate-limit.ts';
import { slugRefusal } from '#lib/server/profile/slug-rules.ts';

export function generateSlug(text: string): string {
	return text
		.toLowerCase()
		.trim()
		.normalize('NFD')
		.replace(/[\u0300-\u036f]/g, '') // Remove accents
		.replace(/[^\w\s-]/g, '')
		.replace(/[\s_]+/g, '-')
		.replace(/--+/g, '-')
		.replace(/^-+|-+$/g, '');
}

export async function ensureUniqueSlug(
	baseSlug: string,
	excludeProfileId?: number
): Promise<string> {
	let slug = baseSlug;
	let counter = 2;

	while (true) {
		const whereClause = excludeProfileId
			? and(eq(profiles.slug, slug), ne(profiles.id, excludeProfileId))
			: eq(profiles.slug, slug);

		const existing = await db.query.profiles.findFirst({
			where: whereClause
		});

		if (!existing) return slug;

		slug = `${baseSlug}-${counter}`;
		counter++;
	}
}

/**
 * The address for a profile this account makes. One with a number behind it tells
 * that somebody has a profile under that name, as trying addresses does (SEC-127),
 * so it counts toward the same number a day. Past it the address says nothing.
 */
export async function newProfileSlug(name: string, userId: string): Promise<string> {
	if (await slugChangeRateLimiter.consumeKey(userId)) return generateUniqueSlug(name);
	return ensureUniqueSlug(`profile-${randomBytes(4).toString('hex')}`);
}

/** The address a new profile starts with: its name, unless that cannot be one. */
export async function generateUniqueSlug(name: string | null, profileId?: number): Promise<string> {
	if (!name?.trim()) {
		return ensureUniqueSlug(profileId ? `profile-${profileId}` : 'profile', profileId);
	}

	let baseSlug = generateSlug(name);
	if (!baseSlug) {
		return ensureUniqueSlug(profileId ? `profile-${profileId}` : 'profile', profileId);
	}

	if (baseSlug.length > 240) {
		baseSlug = baseSlug.substring(0, 240);
	}

	if (slugRefusal(baseSlug)) baseSlug = `profile-${baseSlug}`;

	return ensureUniqueSlug(baseSlug, profileId);
}
