import type { Profiles } from '#lib/server/db/schema.ts';
import { db } from '#lib/server/db/index.ts';
import { eq, and } from 'drizzle-orm';
import { profile_versions, users } from '#lib/server/db/schema.ts';
import { accountBlock } from '#lib/server/auth/account-block.ts';
import { validateToken } from '../auth/token-validation';

/**
 * Whether an account's public pages are closed: its documents, share links
 * and portfolio site.
 *
 * They are while the account is shut out of the app (`accountBlock`):
 * suspended, an erasure pending, or never approved. A suspension that left
 * the account's site and CV online suspended very little, and someone who has
 * asked for their data to be erased has asked for it to stop being published
 * first. The pages come back with the account: lifting a suspension or
 * cancelling an erasure changes nothing else, so nothing has to be
 * republished.
 *
 * Closed to everyone, the owner included, so no route has to work out who is
 * asking before it knows the page exists. A profile with no account behind
 * it is closed too.
 */
export async function publicPagesClosed(userId: string | null | undefined): Promise<boolean> {
	if (!userId) return true;
	const owner = await db.query.users.findFirst({
		where: eq(users.id, userId),
		columns: { is_approved: true, deletion_requested_at: true, suspended_at: true }
	});
	return !owner || accountBlock(owner, false) !== null;
}

export interface AccessControlOptions {
	profile: Profiles;
	token?: string | null;
	userId?: string | null;
	routeType: 'cv' | 'resume' | 'portfolio';
}

export interface AccessControlResult {
	allowed: boolean;
	statusCode: number;
	message: string;
	versionId?: number;
	tokenId?: number;
	/** For token access: what the link was made to open (see $lib/profile-tokens). */
	tokenFormat?: string;
	/** For token access: when the link stops working, if it ever does. */
	tokenExpiresAt?: Date | null;
	accessType: 'public' | 'token' | 'owner';
}

/**
 * Check if a request has access to a profile's resume, CV or portfolio
 * Access is granted in this order:
 * 1. Logged-in user owns the profile (allows ?version param)
 * 2. Public version is set (no auth/token required)
 * 3. Valid token is provided
 * Otherwise, access is denied
 */
export async function checkProfileAccess(
	options: AccessControlOptions
): Promise<AccessControlResult> {
	const { profile, token, userId, routeType } = options;

	// 1. Check if logged-in user owns this profile (before public, so owner can use ?version param)
	if (userId && profile.user_id === userId) {
		return {
			allowed: true,
			statusCode: 200,
			message: 'Owner access granted',
			accessType: 'owner'
		};
	}

	// 2. Check for public version access
	//
	// One column per route type. A route whose column is null is simply not
	// published, which is how the portfolio stays dark until someone sets it
	// — there is no separate enable flag to disagree with this.
	const PUBLIC_VERSION_COLUMN = {
		cv: profile.public_cv_version_id,
		resume: profile.public_resume_version_id,
		portfolio: profile.public_portfolio_version_id
	} as const;
	const publicVersionId = PUBLIC_VERSION_COLUMN[routeType];

	// A number, not merely "not null": every caller loads the whole profile row
	// today, but a row selected without the column would read as undefined here,
	// and `!== null` would let that through as published.
	if (typeof publicVersionId === 'number' && !token) {
		return {
			allowed: true,
			statusCode: 200,
			message: 'Public access granted',
			versionId: publicVersionId,
			accessType: 'public'
		};
	}

	// 3. Check for token access
	if (token) {
		const validationResult = await validateToken(token, profile.id);

		// A link opens the document it was made for, and its PDF, not every
		// document of its version: a link made for the resume used to open the
		// CV too, with its CV-only rows and the references, and the portfolio
		// with them (SEC-030). One made for another document is answered like
		// a link nobody made.
		if (validationResult.valid && validationResult.format === routeType) {
			return {
				allowed: true,
				statusCode: 200,
				message: 'Token access granted',
				versionId: validationResult.profileVersionId,
				tokenId: validationResult.tokenId,
				tokenFormat: validationResult.format,
				tokenExpiresAt: validationResult.expiresAt,
				accessType: 'token'
			};
		}

		// A link made for this profile that has run out says so to whoever has it.
		if (!validationResult.valid && validationResult.known) {
			return {
				allowed: false,
				statusCode: 401,
				message: validationResult.error || 'Invalid or expired access token',
				accessType: 'token'
			};
		}
	}

	// 4. Deny access, with the answer a profile that does not exist gets: a slug is
	// made from a name, so any other tells who has a profile here (SEC-031).
	return {
		allowed: false,
		statusCode: 404,
		message: 'Not found',
		accessType: token ? 'token' : 'public'
	};
}

/**
 * Get version slug by version ID
 * @param versionId The profile version ID
 * @returns Version slug or null if not found
 */
export async function getVersionSlugById(versionId: number): Promise<string | null> {
	const version = await db.query.profile_versions.findFirst({
		where: eq(profile_versions.id, versionId),
		columns: { slug: true }
	});

	return version?.slug || null;
}

/**
 * Get version ID by slug and profile
 */
export async function getVersionIdBySlug(
	profileId: number,
	versionSlug: string
): Promise<number | null> {
	const version = await db.query.profile_versions.findFirst({
		where: and(eq(profile_versions.profile_id, profileId), eq(profile_versions.slug, versionSlug)),
		columns: { id: true }
	});

	return version?.id ?? null;
}
