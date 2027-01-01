/**
 * Codes and tokens: the part of signing in that is kept in the database.
 *
 * The rights live on an `mcp_keys` row, the same as a pasted key's: one
 * profile, one write level, one read level, revoked on Connected Apps. A token
 * only leads to that row, and every check a pasted key gets is made on it on
 * every call. So there is one place where access is decided, and the rate
 * limit, the allowance, the upload links and the record of what an app asked
 * for all work on a signed-in app without knowing it is one.
 *
 * What follows OAuth 2.1 for apps that hold no secret: a code works once and a
 * refresh token works once. Either one coming back a second time means two
 * parties hold it, and which of them is the app cannot be told, so the
 * connection ends and the person signs in again.
 */

import { and, eq, inArray, isNull, lt, or } from 'drizzle-orm';
import { dbDirect as db } from '#lib/server/db/index.ts';
import {
	mcp_keys,
	mcp_oauth_codes,
	mcp_oauth_tokens,
	profiles,
	users
} from '#lib/server/db/schema.ts';
import { accountBlock } from '#lib/server/auth/account-block.ts';
import {
	verifyMcpKeyById,
	type McpReadScope,
	type McpScope,
	type VerifiedMcpKey
} from '#lib/server/mcp/keys.ts';
import { isWebsiteApp, redirectPlace } from './redirect-uris';
import {
	ACCESS_TOKEN_PREFIX,
	CODE_PREFIX,
	hashSecret,
	newSecret,
	REFRESH_TOKEN_PREFIX,
	verifierMatches
} from './secrets';

const MINUTE = 60 * 1000;
const DAY = 24 * 60 * MINUTE;

export const CODE_TTL_MS = 5 * MINUTE;
export const ACCESS_TOKEN_TTL_MS = 60 * MINUTE;
/** Counted from the last refresh, so an app in use never has to ask again. */
export const REFRESH_TOKEN_TTL_MS = 90 * DAY;
/**
 * How long a used refresh token still works. An app whose answer got lost on
 * the way tries again with the old one, and two windows of one editor refresh
 * at the same moment. Without this each of those would end the connection.
 */
export const REFRESH_RETRY_MS = MINUTE;

export interface IssuedTokens {
	accessToken: string;
	refreshToken: string;
	expiresInSeconds: number;
	scope: McpScope;
	readScope: McpReadScope;
}

/** Null is `invalid_grant`, whatever the reason: the app does the same either way. */
export type GrantResult = IssuedTokens | null;

type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0];

export interface CodeRequest {
	userId: string;
	profileId: number;
	scope: McpScope;
	readScope: McpReadScope;
	name: string;
	clientId: string;
	redirectUri: string;
	codeChallenge: string;
}

/** The code for an app someone just allowed, or null when the profile is not theirs. */
export async function createAuthorizationCode(
	request: CodeRequest,
	now = new Date()
): Promise<string | null> {
	const [owned] = await db
		.select({ id: profiles.id })
		.from(profiles)
		.where(and(eq(profiles.id, request.profileId), eq(profiles.user_id, request.userId)))
		.limit(1);
	if (!owned) return null;

	// Clearing up here keeps the table small without a job: a code is dead after
	// minutes, and a day leaves time to notice one being used twice.
	await db
		.delete(mcp_oauth_codes)
		.where(lt(mcp_oauth_codes.expires_at, new Date(now.getTime() - DAY)));

	const code = newSecret(CODE_PREFIX);
	await db.insert(mcp_oauth_codes).values({
		code_hash: code.hash,
		user_id: request.userId,
		profile_id: request.profileId,
		scope: request.scope,
		read_scope: request.readScope,
		name: request.name,
		client_id: request.clientId,
		redirect_uri: request.redirectUri,
		code_challenge: request.codeChallenge,
		expires_at: new Date(now.getTime() + CODE_TTL_MS)
	});
	return code.value;
}

/** Trade a code for a connection and its first tokens. */
export async function redeemCode(
	presented: { code: string; clientId: string; redirectUri: string; verifier: string },
	now = new Date()
): Promise<GrantResult> {
	if (!presented.code.startsWith(CODE_PREFIX)) return null;
	const codeIs = eq(mcp_oauth_codes.code_hash, hashSecret(presented.code));

	// Taken in one statement and before anything is checked, so two requests
	// with one code cannot both get past, and a wrong guess at the rest uses the
	// code up.
	const [code] = await db
		.update(mcp_oauth_codes)
		.set({ used_at: now })
		.where(and(codeIs, isNull(mcp_oauth_codes.used_at)))
		.returning();
	if (!code) {
		const [used] = await db
			.select({ mcp_key_id: mcp_oauth_codes.mcp_key_id })
			.from(mcp_oauth_codes)
			.where(codeIs)
			.limit(1);
		if (used?.mcp_key_id) await endConnection(used.mcp_key_id, 'a code was used twice');
		return null;
	}

	if (code.expires_at < now) return null;
	if (code.client_id !== presented.clientId) return null;
	if (code.redirect_uri !== presented.redirectUri) return null;
	if (!verifierMatches(presented.verifier, code.code_challenge)) return null;

	// Minutes have passed since "Allow". An account suspended in between must not
	// come out of it with a new connection, usable once the suspension is lifted.
	const [owner] = await db
		.select({
			is_approved: users.is_approved,
			deletion_requested_at: users.deletion_requested_at,
			suspended_at: users.suspended_at
		})
		.from(profiles)
		.innerJoin(users, eq(users.id, profiles.user_id))
		.where(and(eq(profiles.id, code.profile_id), eq(profiles.user_id, code.user_id)))
		.limit(1);
	if (!owner || accountBlock(owner, false)) return null;

	const scope = code.scope as McpScope;
	const readScope = code.read_scope as McpReadScope;
	const connect = db.transaction(async (tx) => {
		await replaceEarlier(tx, code);
		const [connection] = await tx
			.insert(mcp_keys)
			.values({
				user_id: code.user_id,
				profile_id: code.profile_id,
				name: code.name,
				scope,
				read_scope: readScope,
				oauth_redirect_host: redirectPlace(code.redirect_uri).name,
				expires_at: new Date(now.getTime() + REFRESH_TOKEN_TTL_MS)
			})
			.returning({ id: mcp_keys.id });
		const [kept] = await tx
			.update(mcp_oauth_codes)
			.set({ mcp_key_id: connection.id })
			.where(eq(mcp_oauth_codes.id, code.id))
			.returning({ id: mcp_oauth_codes.id });
		// The code is gone: the account's keys were revoked while this ran
		// (account/revoke-keys.ts), and this one would outlive that.
		if (!kept) throw new CodeWithdrawn();
		const tokens = await issue(tx, connection.id, code.client_id, now);
		return { ...tokens, scope, readScope };
	});
	return connect.catch((err) => {
		if (err instanceof CodeWithdrawn) return null;
		throw err;
	});
}

class CodeWithdrawn extends Error {}

/**
 * End what this app had on this profile before. An app disconnected in its own
 * settings rarely tells us, so signing in again would leave the old connection
 * on Connected Apps next to the new one, still usable by whoever holds its
 * tokens.
 *
 * Only for an app that is a website. A program on someone's computer has the
 * same client id on each of their computers, and those are connections of their
 * own: replacing them would have a laptop and a desktop sign each other out.
 */
async function replaceEarlier(
	tx: Tx,
	code: { user_id: string; profile_id: number; client_id: string; redirect_uri: string }
): Promise<void> {
	if (!isWebsiteApp(code.redirect_uri)) return;
	await tx
		.update(mcp_keys)
		.set({ revoked: true })
		.where(
			and(
				eq(mcp_keys.user_id, code.user_id),
				eq(mcp_keys.profile_id, code.profile_id),
				eq(mcp_keys.oauth_redirect_host, redirectPlace(code.redirect_uri).name),
				eq(mcp_keys.revoked, false),
				inArray(
					mcp_keys.id,
					tx
						.select({ id: mcp_oauth_tokens.mcp_key_id })
						.from(mcp_oauth_tokens)
						.where(eq(mcp_oauth_tokens.client_id, code.client_id))
				)
			)
		);
}

/** Trade a refresh token for a new pair. */
export async function refreshTokens(
	presented: { refreshToken: string; clientId: string },
	now = new Date()
): Promise<GrantResult> {
	if (!presented.refreshToken.startsWith(REFRESH_TOKEN_PREFIX)) return null;
	const [row] = await db
		.select()
		.from(mcp_oauth_tokens)
		.where(eq(mcp_oauth_tokens.refresh_hash, hashSecret(presented.refreshToken)))
		.limit(1);
	if (!row || row.client_id !== presented.clientId) return null;
	if (row.refresh_expires_at < now) return null;

	const key = await verifyMcpKeyById(row.mcp_key_id);
	if (!key) return null;

	// One statement decides who uses it first. Everyone after that has the short
	// retry window, counted from the first use.
	const [first] = await db
		.update(mcp_oauth_tokens)
		.set({ refresh_used_at: now })
		.where(and(eq(mcp_oauth_tokens.id, row.id), isNull(mcp_oauth_tokens.refresh_used_at)))
		.returning({ id: mcp_oauth_tokens.id });
	if (!first) {
		const usedAt = row.refresh_used_at?.getTime() ?? now.getTime();
		if (now.getTime() - usedAt > REFRESH_RETRY_MS) {
			await endConnection(row.mcp_key_id, 'a refresh token was used twice');
			return null;
		}
	}

	return db.transaction(async (tx) => {
		await tx
			.update(mcp_keys)
			.set({ expires_at: new Date(now.getTime() + REFRESH_TOKEN_TTL_MS) })
			.where(eq(mcp_keys.id, row.mcp_key_id));
		// Rows whose refresh token could not be used again anyway.
		await tx.delete(mcp_oauth_tokens).where(lt(mcp_oauth_tokens.refresh_expires_at, now));
		const tokens = await issue(tx, row.mcp_key_id, row.client_id, now);
		return { ...tokens, scope: key.scope, readScope: key.readScope };
	});
}

async function issue(tx: Tx, keyId: number, clientId: string, now: Date) {
	const access = newSecret(ACCESS_TOKEN_PREFIX);
	const refresh = newSecret(REFRESH_TOKEN_PREFIX);
	await tx.insert(mcp_oauth_tokens).values({
		mcp_key_id: keyId,
		client_id: clientId,
		access_hash: access.hash,
		access_expires_at: new Date(now.getTime() + ACCESS_TOKEN_TTL_MS),
		refresh_hash: refresh.hash,
		refresh_expires_at: new Date(now.getTime() + REFRESH_TOKEN_TTL_MS)
	});
	return {
		accessToken: access.value,
		refreshToken: refresh.value,
		expiresInSeconds: ACCESS_TOKEN_TTL_MS / 1000
	};
}

/** The connection an access token belongs to, with every check a pasted key gets. */
export async function verifyAccessToken(
	token: string,
	now = new Date()
): Promise<VerifiedMcpKey | null> {
	if (!token.startsWith(ACCESS_TOKEN_PREFIX)) return null;
	const [row] = await db
		.select({
			mcp_key_id: mcp_oauth_tokens.mcp_key_id,
			access_expires_at: mcp_oauth_tokens.access_expires_at
		})
		.from(mcp_oauth_tokens)
		.where(eq(mcp_oauth_tokens.access_hash, hashSecret(token)))
		.limit(1);
	if (!row || row.access_expires_at < now) return null;
	return verifyMcpKeyById(row.mcp_key_id);
}

/**
 * An app signing itself out (RFC 7009). Either token ends the whole connection:
 * the app is done, and an access token left working for the rest of its hour
 * would be a surprise to whoever pressed the button.
 */
export async function revokeByToken(token: string): Promise<void> {
	const hash = hashSecret(token);
	const [row] = await db
		.select({ mcp_key_id: mcp_oauth_tokens.mcp_key_id })
		.from(mcp_oauth_tokens)
		.where(or(eq(mcp_oauth_tokens.access_hash, hash), eq(mcp_oauth_tokens.refresh_hash, hash)))
		.limit(1);
	if (row) await endConnection(row.mcp_key_id, 'the app signed out');
}

async function endConnection(keyId: number, why: string): Promise<void> {
	await db.update(mcp_keys).set({ revoked: true }).where(eq(mcp_keys.id, keyId));
	console.warn(`[mcp-oauth] ended connection ${keyId}: ${why}`);
}
