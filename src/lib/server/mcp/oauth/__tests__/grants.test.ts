/**
 * Codes and tokens, run against tables held in memory.
 *
 * What matters here is what happens the second time: a code or a refresh token
 * that comes back is the sign of a stolen one. That is state, so the database is
 * replaced by one that keeps rows and applies the conditions, and not by canned
 * answers that would agree with whatever the code does.
 */
import { createHash } from 'node:crypto';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import type { CodeRequest } from '../grants';

type Row = Record<string, unknown>;
type Test = (row: Row) => boolean;
type Column = { col: string };

const tables: Record<string, Row[]> = {};
let nextId = 1;

function table(name: string, columns: string[]) {
	return {
		__name: name,
		...Object.fromEntries(columns.map((col) => [col, { col }]))
	} as { __name: string } & Record<string, Column>;
}

const isColumn = (v: unknown): v is Column => typeof v === 'object' && v !== null && 'col' in v;

vi.mock('drizzle-orm', () => ({
	// A condition joining two tables compares columns; the fake join below has
	// already matched the rows, so it holds.
	eq:
		(a: Column, b: unknown): Test =>
		(row) =>
			isColumn(b) || row[a.col] === b,
	lt:
		(a: Column, b: Date): Test =>
		(row) =>
			(row[a.col] as Date) < b,
	inArray:
		(a: Column, found: { rows: Row[] }): Test =>
		(row) =>
			found.rows.some((other) => Object.values(other)[0] === row[a.col]),
	isNull:
		(a: Column): Test =>
		(row) =>
			row[a.col] === null || row[a.col] === undefined,
	and:
		(...tests: Test[]): Test =>
		(row) =>
			tests.every((t) => t(row)),
	or:
		(...tests: Test[]): Test =>
		(row) =>
			tests.some((t) => t(row))
}));

vi.mock('#lib/server/db/schema.ts', () => ({
	mcp_keys: table('mcp_keys', [
		'id',
		'user_id',
		'profile_id',
		'oauth_redirect_host',
		'revoked',
		'expires_at'
	]),
	mcp_oauth_codes: table('mcp_oauth_codes', [
		'id',
		'code_hash',
		'used_at',
		'expires_at',
		'mcp_key_id'
	]),
	mcp_oauth_tokens: table('mcp_oauth_tokens', [
		'id',
		'mcp_key_id',
		'client_id',
		'access_hash',
		'access_expires_at',
		'refresh_hash',
		'refresh_expires_at',
		'refresh_used_at'
	]),
	// The owner's account state sits on the profile row here, joined already.
	profiles: table('profiles', ['id', 'user_id']),
	users: table('users', ['id', 'is_approved', 'deletion_requested_at', 'suspended_at'])
}));

vi.mock('#lib/server/db/index.ts', () => {
	const rows = (t: { __name: string }) => (tables[t.__name] ??= []);
	const db = {
		select: (fields?: Record<string, Column>) => ({
			from: (t: { __name: string }) => {
				const read = {
					innerJoin: () => read,
					where: (test: Test) => {
						const found = rows(t)
							.filter(test)
							.map((row) =>
								fields
									? Object.fromEntries(Object.entries(fields).map(([k, { col }]) => [k, row[col]]))
									: { ...row }
							);
						// `rows` is for a query used inside another one's condition.
						return { rows: found, limit: async (n: number) => found.slice(0, n) };
					}
				};
				return read;
			}
		}),
		insert: (t: { __name: string }) => ({
			values: (values: Row) => {
				const row = { id: nextId++, revoked: false, ...values };
				rows(t).push(row);
				return Object.assign(Promise.resolve(), { returning: async () => [{ ...row }] });
			}
		}),
		update: (t: { __name: string }) => ({
			set: (values: Row) => ({
				where: (test: Test) => {
					const hit = rows(t).filter(test);
					for (const row of hit) Object.assign(row, values);
					return Object.assign(Promise.resolve(), {
						returning: async () => hit.map((row) => ({ ...row }))
					});
				}
			})
		}),
		delete: (t: { __name: string }) => ({
			where: async (test: Test) => {
				tables[t.__name] = rows(t).filter((row) => !test(row));
			}
		}),
		transaction: (run: (tx: unknown) => unknown) => run(db)
	};
	return { db, dbDirect: db };
});

// The checks on the row itself are keys.test.ts's; here only that they are asked.
vi.mock('#lib/server/mcp/keys.ts', () => ({
	verifyMcpKeyById: async (id: number) => {
		const row = (tables.mcp_keys ?? []).find((key) => key.id === id);
		if (!row || row.revoked) return null;
		return { keyId: id, scope: row.scope, readScope: row.read_scope, profileId: row.profile_id };
	}
}));

const {
	ACCESS_TOKEN_TTL_MS,
	CODE_TTL_MS,
	createAuthorizationCode,
	redeemCode,
	REFRESH_RETRY_MS,
	REFRESH_TOKEN_TTL_MS,
	refreshTokens,
	revokeByToken,
	verifyAccessToken
} = await import('../grants');

const START = new Date('2027-01-01T12:00:00Z');
const later = (ms: number) => new Date(START.getTime() + ms);
const verifier = 'v'.repeat(43);
const redirectUri = 'https://assistant.example/callback';
const clientId = 'https://assistant.example/client.json';

const allow = (over: Partial<CodeRequest> = {}) =>
	createAuthorizationCode(
		{
			userId: 'user-1',
			profileId: 12,
			scope: 'propose',
			readScope: 'record',
			name: 'Assistant',
			clientId,
			redirectUri,
			codeChallenge: createHash('sha256').update(verifier).digest('base64url'),
			...over
		},
		START
	);

const redeem = (code: string, over: Record<string, string> = {}, at = START) =>
	redeemCode({ code, clientId, redirectUri, verifier, ...over }, at);

async function connect(over: Partial<CodeRequest> = {}) {
	const code = (await allow(over))!;
	const { clientId: app = clientId, redirectUri: address = redirectUri } = over;
	const tokens = await redeem(code, { clientId: app, redirectUri: address });
	if (!tokens) throw new Error('did not connect');
	return tokens;
}

beforeEach(() => {
	for (const name of Object.keys(tables)) delete tables[name];
	tables.profiles = [
		{
			id: 12,
			user_id: 'user-1',
			is_approved: true,
			deletion_requested_at: null,
			suspended_at: null
		}
	];
	vi.spyOn(console, 'warn').mockImplementation(() => {});
});

describe('a code', () => {
	it('becomes a connection with what the person chose', async () => {
		const tokens = await connect();
		expect(tokens).toMatchObject({ scope: 'propose', readScope: 'record', expiresInSeconds: 3600 });
		expect(tables.mcp_keys).toHaveLength(1);
		expect(tables.mcp_keys[0]).toMatchObject({
			user_id: 'user-1',
			profile_id: 12,
			name: 'Assistant',
			oauth_redirect_host: 'assistant.example'
		});
	});

	it('is refused for a profile of someone else', async () => {
		tables.profiles[0].user_id = 'user-2';
		expect(await allow()).toBeNull();
	});

	// Revoking an account's keys deletes its codes first (account/revoke-keys.ts).
	it('gives nothing when it is taken away while it is traded', async () => {
		const code = (await allow())!;
		const { dbDirect } = (await import('#lib/server/db/index.ts')) as unknown as {
			dbDirect: { transaction: (run: (tx: unknown) => unknown) => unknown };
		};
		const transaction = vi.spyOn(dbDirect, 'transaction').mockImplementationOnce((run) => {
			tables.mcp_oauth_codes = [];
			return run(dbDirect);
		});
		expect(await redeem(code)).toBeNull();
		expect(transaction).toHaveBeenCalledOnce();
	});

	it('leaves nothing readable in the database', async () => {
		const code = (await allow())!;
		const tokens = (await redeem(code))!;
		const stored = JSON.stringify(tables);
		for (const secret of [code, tokens.accessToken, tokens.refreshToken]) {
			expect(stored).not.toContain(secret);
		}
	});

	it('works once, and a second use ends the connection it made', async () => {
		const code = (await allow())!;
		const tokens = (await redeem(code))!;
		expect(await redeem(code)).toBeNull();
		expect(await verifyAccessToken(tokens.accessToken, START)).toBeNull();
		expect(tables.mcp_keys[0].revoked).toBe(true);
	});

	it.each([
		['another app', { clientId: 'https://other.example/client.json' }],
		['another address', { redirectUri: 'https://assistant.example/other' }],
		['the wrong verifier', { verifier: 'w'.repeat(43) }]
	])('is refused with %s, and used up by the attempt', async (_what, over) => {
		const code = (await allow())!;
		expect(await redeem(code, over)).toBeNull();
		expect(await redeem(code)).toBeNull();
		expect(tables.mcp_keys ?? []).toHaveLength(0);
	});

	it('runs out', async () => {
		expect(await redeem((await allow())!, {}, later(CODE_TTL_MS + 1))).toBeNull();
	});

	it('is refused when the account was suspended in the meantime', async () => {
		const code = (await allow())!;
		tables.profiles[0].suspended_at = START;
		expect(await redeem(code)).toBeNull();
		expect(tables.mcp_keys ?? []).toHaveLength(0);
	});
});

describe('signing in again', () => {
	const works = async (tokens: { accessToken: string }) =>
		(await verifyAccessToken(tokens.accessToken, START)) !== null;

	it('replaces what the same website had on the profile', async () => {
		const first = await connect({ readScope: 'documents' });
		const second = await connect();
		expect(await works(first)).toBe(false);
		expect(await refreshTokens({ refreshToken: first.refreshToken, clientId }, START)).toBeNull();
		expect(await works(second)).toBe(true);
		expect(tables.mcp_keys.map((key) => key.revoked)).toEqual([true, false]);
	});

	it('replaces nothing when the code is refused', async () => {
		const first = await connect();
		expect(await redeem((await allow())!, { verifier: 'w'.repeat(43) })).toBeNull();
		expect(await works(first)).toBe(true);
	});

	it.each([
		['another profile', { profileId: 13 }],
		['another app on the same site', { clientId: 'https://assistant.example/other.json' }],
		['the same app at another address', { redirectUri: 'https://elsewhere.example/callback' }]
	])('leaves %s alone', async (_what, over) => {
		tables.profiles.push({ ...tables.profiles[0], id: 13 });
		const first = await connect();
		await connect(over);
		expect(await works(first)).toBe(true);
	});

	it("leaves someone else's connection with the same app alone", async () => {
		const first = await connect();
		tables.mcp_keys[0].user_id = 'user-2';
		await connect();
		expect(await works(first)).toBe(true);
	});

	it('leaves a pasted key alone', async () => {
		tables.mcp_keys = [{ id: 900, user_id: 'user-1', profile_id: 12, revoked: false }];
		await connect();
		expect(tables.mcp_keys[0].revoked).toBe(false);
	});

	it.each([
		'http://localhost:4100/callback',
		'cursor://anysphere.cursor/callback',
		'https://vscode.dev/redirect',
		'https://insiders.vscode.dev/redirect'
	])('keeps both for a program on a computer (%s), which may be two computers', async (address) => {
		const laptop = await connect({ redirectUri: address });
		const desktop = await connect({ redirectUri: address });
		expect(await works(laptop)).toBe(true);
		expect(await works(desktop)).toBe(true);
	});
});

describe('an access token', () => {
	it('leads to the connection until it runs out', async () => {
		const { accessToken } = await connect();
		expect(await verifyAccessToken(accessToken, later(ACCESS_TOKEN_TTL_MS - 1))).toMatchObject({
			profileId: 12,
			scope: 'propose'
		});
		expect(await verifyAccessToken(accessToken, later(ACCESS_TOKEN_TTL_MS + 1))).toBeNull();
	});

	it('stops at once when the connection is revoked', async () => {
		const { accessToken } = await connect();
		tables.mcp_keys[0].revoked = true;
		expect(await verifyAccessToken(accessToken, START)).toBeNull();
	});

	it('cannot be a refresh token', async () => {
		const { refreshToken } = await connect();
		expect(await verifyAccessToken(refreshToken, START)).toBeNull();
	});
});

describe('a refresh token', () => {
	it('gives a new pair on the same connection, and keeps it alive', async () => {
		const first = await connect();
		const at = later(ACCESS_TOKEN_TTL_MS);
		const second = (await refreshTokens({ refreshToken: first.refreshToken, clientId }, at))!;
		expect(second.refreshToken).not.toBe(first.refreshToken);
		expect(await verifyAccessToken(second.accessToken, at)).not.toBeNull();
		expect(tables.mcp_keys).toHaveLength(1);
		expect(tables.mcp_keys[0].expires_at).toEqual(new Date(at.getTime() + REFRESH_TOKEN_TTL_MS));
	});

	it('can be tried again shortly after, for an answer that got lost', async () => {
		const { refreshToken } = await connect();
		expect(await refreshTokens({ refreshToken, clientId }, START)).not.toBeNull();
		expect(
			await refreshTokens({ refreshToken, clientId }, later(REFRESH_RETRY_MS - 1))
		).not.toBeNull();
		expect(tables.mcp_keys[0].revoked).toBe(false);
	});

	it('ends the connection when it comes back later', async () => {
		const { refreshToken } = await connect();
		const next = (await refreshTokens({ refreshToken, clientId }, START))!;
		const at = later(REFRESH_RETRY_MS + 1);
		expect(await refreshTokens({ refreshToken, clientId }, at)).toBeNull();
		expect(await verifyAccessToken(next.accessToken, at)).toBeNull();
		expect(await refreshTokens({ refreshToken: next.refreshToken, clientId }, at)).toBeNull();
	});

	it('does not get a longer retry window from being retried', async () => {
		const { refreshToken } = await connect();
		await refreshTokens({ refreshToken, clientId }, START);
		await refreshTokens({ refreshToken, clientId }, later(REFRESH_RETRY_MS - 1));
		expect(await refreshTokens({ refreshToken, clientId }, later(REFRESH_RETRY_MS + 1))).toBeNull();
	});

	it('is refused to another app, which does not use it up', async () => {
		const { refreshToken } = await connect();
		expect(await refreshTokens({ refreshToken, clientId: 'sjsapp_other' }, START)).toBeNull();
		expect(await refreshTokens({ refreshToken, clientId }, START)).not.toBeNull();
	});

	it('runs out, and does not work on a revoked connection', async () => {
		const { refreshToken } = await connect();
		expect(
			await refreshTokens({ refreshToken, clientId }, later(REFRESH_TOKEN_TTL_MS + 1))
		).toBeNull();
		tables.mcp_keys[0].revoked = true;
		expect(await refreshTokens({ refreshToken, clientId }, START)).toBeNull();
	});
});

describe('revokeByToken', () => {
	it.each(['accessToken', 'refreshToken'] as const)(
		'ends the connection by its %s',
		async (which) => {
			const tokens = await connect();
			await revokeByToken(tokens[which]);
			expect(tables.mcp_keys[0].revoked).toBe(true);
		}
	);

	it('leaves everything alone for a token it does not know', async () => {
		await connect();
		await revokeByToken('sjsmcpat_unknown');
		expect(tables.mcp_keys[0].revoked).toBe(false);
	});
});
