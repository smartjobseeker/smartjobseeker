/**
 * POST /api/mcp — the Model Context Protocol server.
 *
 * One endpoint, JSON-RPC over POST, no session. See `mcp/protocol.ts` for why
 * it is hand-written and stateless, and `mcp/tiers.ts` for what a call is
 * allowed to do once it gets here.
 *
 * This route is in `PUBLIC_API_ROUTES` because it does its own authentication —
 * a bearer token against `mcp_keys`, which is a different table from the device
 * keys and cannot be satisfied by one. The token is a key someone pasted into
 * the app, or one the app got by signing in (`mcp/oauth/grants.ts`); both lead
 * to a row there, and nothing past `verify` can tell them apart.
 */

import { isHttpError } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import {
	createRateLimitResponse,
	mcpAccountRateLimiter,
	mcpRateLimiter,
	writeBudgetLimiter
} from '#lib/server/middleware/rate-limit.ts';
import { bodyKb, withinWriteBudget } from '#lib/server/middleware/write-budget.ts';
import { readJson } from '#lib/server/utils/api-helpers.ts';
import { checkMcpAllowance, recordMcpCall } from '#lib/server/billing/require-mcp-allowance.ts';
import { callTool, type ToolResult } from '#lib/server/mcp/call.ts';
import { recordMcpClient, verifyMcpKey, type VerifiedMcpKey } from '#lib/server/mcp/keys.ts';
import { verifyAccessToken } from '#lib/server/mcp/oauth/grants.ts';
import { challengeFor } from '#lib/server/mcp/oauth/metadata.ts';
import { ACCESS_TOKEN_PREFIX } from '#lib/server/mcp/oauth/secrets.ts';
import {
	isNotification,
	isRpcRequest,
	PROTOCOL_VERSION,
	rpcError,
	rpcResult,
	RPC,
	SERVER_INFO,
	type RpcRequest,
	type RpcResponse
} from '#lib/server/mcp/protocol.ts';
import { instructionsFor, toolsFor, type ToolListing } from '#lib/server/mcp/tools.ts';

/**
 * The largest message read. Files go through an upload link, so what arrives
 * here is text, and the longest of it is a handful of pasted job postings.
 */
const MAX_MESSAGE_BYTES = 2 * 1024 * 1024;

/**
 * The bearer token, and only the bearer token.
 *
 * No cookie fallback. A browser sending credentials automatically is how a page
 * on another origin gets to make authenticated calls, and this endpoint's whole
 * job is writing to a profile. A client that has no key does not get in by
 * happening to be logged in.
 */
function bearer(request: Request): string | null {
	const header = request.headers.get('authorization');
	if (!header) return null;
	const [scheme, ...rest] = header.split(' ');
	if (scheme.toLowerCase() !== 'bearer') return null;
	const token = rest.join(' ').trim();
	return token || null;
}

/**
 * 401 with a `WWW-Authenticate` header, as the MCP authorization spec expects.
 *
 * Deliberately says nothing about *why*. Unknown, revoked, expired and
 * bound-to-a-deleted-profile are one answer, because an agent that can tell
 * them apart can enumerate which keys exist.
 *
 * The header also names where an app finds out how to sign in, which is how one
 * that was given only this address gets from here to the consent page.
 */
function unauthorized(url: URL, presented: boolean): Response {
	return new Response(JSON.stringify({ error: 'invalid_token' }), {
		status: 401,
		headers: {
			'content-type': 'application/json',
			'www-authenticate': challengeFor(url, presented)
		}
	});
}

/**
 * Run a tool call inside the user's allowance, and count it if it worked.
 *
 * The allowance is billing's (planning/MCP-FREE-ALLOWANCE.md in sjs-ops) and
 * stays out of `tiers.ts`, which grades a write by what it can damage and must
 * never depend on a plan. Over the allowance is a tool result, not an RPC
 * error, so the agent reads the message and passes it on instead of the client
 * swallowing or retrying it. A refusal of the agent's own making does not
 * count: an agent retrying a mistake would burn the allowance.
 */
async function callWithinAllowance(
	name: string,
	args: Record<string, unknown>,
	key: VerifiedMcpKey,
	origin: string,
	listing: ToolListing
): Promise<ToolResult> {
	const allowance = await checkMcpAllowance(key.userId, origin);
	if (!allowance.allowed) {
		return { content: [{ type: 'text', text: allowance.message }], isError: true };
	}

	const result = await callTool(name, args, key, listing);
	if (result.isError) return result;

	// The call already happened, so a counter that fails to write must not turn
	// it into an error the agent would retry.
	try {
		await recordMcpCall(key.userId);
		console.log(`[mcp] call ${name} user=${key.userId} key=${key.keyId}`);
	} catch (e) {
		console.error(`[mcp] could not count ${name} for user=${key.userId}`, e);
	}

	if (!allowance.note) return result;
	return { ...result, content: [...result.content, { type: 'text', text: allowance.note }] };
}

async function handleMessage(
	message: RpcRequest,
	key: VerifiedMcpKey,
	origin: string,
	listing: ToolListing
): Promise<RpcResponse | null> {
	const id = message.id ?? null;

	switch (message.method) {
		case 'initialize':
			// What connected, for the key's row on Connected Apps: the one moment a
			// client says what it is.
			recordMcpClient(key.keyId, message.params?.clientInfo);
			return rpcResult(id, {
				protocolVersion: PROTOCOL_VERSION,
				// Tools only. No `resources`, no `prompts`, and no `completions` —
				// declaring a capability this server does not implement is how a client
				// ends up calling a method that 404s mid-conversation.
				capabilities: { tools: { listChanged: false } },
				serverInfo: SERVER_INFO,
				// Next to the tool list rather than here, because it names tools and
				// is filtered by the same read scope they are. Two copies of that
				// filter is one copy that goes stale.
				instructions: instructionsFor(key.readScope, key.scope, listing)
			});

		case 'ping':
			return rpcResult(id, {});

		case 'tools/list':
			// The profile, so the parent-owned contracts get the list they promise.
			// Without it they say "listed below" over nothing, and naming a group
			// becomes guess-refuse-retry.
			return rpcResult(id, {
				tools: await toolsFor(key.scope, key.readScope, { profileId: key.profileId }, listing)
			});

		case 'tools/call': {
			const params = message.params ?? {};
			const name = params.name;
			if (typeof name !== 'string') {
				return rpcError(id, RPC.INVALID_PARAMS, 'A tool name is required.');
			}

			const args =
				typeof params.arguments === 'object' && params.arguments !== null
					? (params.arguments as Record<string, unknown>)
					: {};

			try {
				return rpcResult(id, await callWithinAllowance(name, args, key, origin, listing));
			} catch (e) {
				// A thrown error here is ours, not the caller's: every refusal the agent
				// could act on is already returned as an `isError` tool result. So this
				// is logged and answered generically rather than reflected back, which
				// would put stack frames and column names in a third party's transcript.
				console.error(`[mcp] ${name} failed`, e);
				return rpcError(id, RPC.INTERNAL_ERROR, 'That call could not be completed.');
			}
		}

		default:
			// A notification for an unimplemented method is simply dropped — the spec
			// forbids replying to one at all, and `notifications/initialized` arrives
			// on every connection.
			if (isNotification(message)) return null;
			return rpcError(id, RPC.METHOD_NOT_FOUND, `Unknown method "${message.method}".`);
	}
}

function rpcResponse(message: RpcResponse, status = 200): Response {
	return new Response(JSON.stringify(message), {
		status,
		headers: { 'content-type': 'application/json' }
	});
}

export const POST: RequestHandler = async ({ request, url }) => {
	const token = bearer(request);
	if (!token) return unauthorized(url, false);

	const key = token.startsWith(ACCESS_TOKEN_PREFIX)
		? await verifyAccessToken(token)
		: await verifyMcpKey(token);
	if (!key) return unauthorized(url, true);

	// Keyed on the credential rather than the address: an agent and its user
	// share an IP, and one runaway client must not starve the others on it.
	if (!(await mcpRateLimiter.consumeKey(`mcp:${key.keyId}`))) {
		return createRateLimitResponse(mcpRateLimiter.retryAfterSeconds());
	}
	// And on the account, which can make as many keys as it likes.
	if (!(await mcpAccountRateLimiter.consumeKey(`mcp-user:${key.userId}`))) {
		return createRateLimitResponse(mcpAccountRateLimiter.retryAfterSeconds());
	}

	// `?tools=per-section` on the server's address asks for the list from before
	// the generic verbs: one tool per section and verb (mcp/tools.ts ToolListing).
	const listing: ToolListing =
		url.searchParams.get('tools') === 'per-section' ? 'per_section' : 'generic';

	// With everything else the account sends us to keep (SEC-107).
	if (!(await withinWriteBudget(key.userId, bodyKb(request)))) {
		return createRateLimitResponse(writeBudgetLimiter.retryAfterSeconds());
	}

	let body: unknown;
	try {
		body = await readJson(request, MAX_MESSAGE_BYTES);
	} catch (e) {
		const tooLarge = isHttpError(e) && e.status === 413;
		return rpcResponse(
			tooLarge
				? rpcError(null, RPC.INVALID_REQUEST, 'That message is too large.')
				: rpcError(null, RPC.PARSE_ERROR, 'Invalid JSON.'),
			tooLarge ? 413 : 400
		);
	}

	// One message per request. The protocol version served has no batches
	// (`mcp/protocol.ts`), and an array would run any number of calls for the
	// one token the rate limit took above (SEC-007).
	if (Array.isArray(body)) {
		return rpcResponse(
			rpcError(null, RPC.INVALID_REQUEST, 'Batches are not supported. Send one message.'),
			400
		);
	}
	if (!isRpcRequest(body)) {
		return rpcResponse(rpcError(null, RPC.INVALID_REQUEST, 'Not a JSON-RPC 2.0 request.'));
	}

	const response = await handleMessage(body, key, url.origin, listing);
	// A notification gets 202 with no body, which tells the client it was
	// accepted rather than ignored.
	return response ? rpcResponse(response) : new Response(null, { status: 202 });
};

/**
 * GET is where a client would open the server→client SSE stream. There isn't
 * one — see `mcp/protocol.ts`. 405 with `Allow` is the spec's answer for a
 * server that does not offer it, and it is what stops a client waiting on a
 * stream that will never carry anything.
 */
export const GET: RequestHandler = async () =>
	new Response(JSON.stringify({ error: 'This server does not stream. POST JSON-RPC instead.' }), {
		status: 405,
		headers: { 'content-type': 'application/json', allow: 'POST' }
	});
