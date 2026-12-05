/**
 * Making a share link: a token that opens one of a profile's library
 * versions for whoever holds it. The Share Links page and the demo persona's
 * seed both write through here, so a seeded link is one the page could have
 * made.
 */

import crypto from 'node:crypto';
import { dbDirect as db } from '#lib/server/db/index.ts';
import { profile_tokens } from '#lib/server/db/schema.ts';
import type { TokenFormat, TokenViewMode } from '#lib/profile-tokens.ts';

export interface NewShareLink {
	/** A `profile_versions` id. The caller has checked it belongs to the profile. */
	versionId: number;
	name?: string | null;
	notes?: string | null;
	format: TokenFormat;
	viewMode: TokenViewMode;
	visitLimit?: number | null;
	expiresAt?: Date | null;
	/** When it was made. The seed dates its links; the page leaves this out. */
	createdAt?: Date;
}

export function hashShareToken(token: string): string {
	return crypto.createHash('sha256').update(token).digest('hex');
}

export async function createShareLink(link: NewShareLink): Promise<{ id: number; token: string }> {
	const token = crypto.randomBytes(16).toString('hex');
	const [row] = await db
		.insert(profile_tokens)
		.values({
			token,
			token_hash: hashShareToken(token),
			name: link.name?.trim() || null,
			notes: link.notes?.trim() || null,
			profile_version: link.versionId,
			format: link.format,
			view_mode: link.viewMode,
			visit_limit: link.visitLimit ?? null,
			expires_at: link.expiresAt ?? null,
			date_created: link.createdAt ?? new Date()
		})
		.returning({ id: profile_tokens.id });
	return { id: row.id, token };
}
